# Arquitectura Técnica — Planner de Gastos Mensuales (`presupuest-app`)

Este documento describe la arquitectura, el flujo de datos, las invariantes de dominio, la sincronización opcional con Supabase y la estrategia de pruebas de `presupuest-app`.

---

## 1. Visión General (Big Picture)

`presupuest-app` es una SPA/PWA *local-first* construida con **React 19**, **Vite 7** y **Tailwind CSS v4**, con sincronización opcional en la nube sobre **Supabase (Auth + PostgreSQL RLS)**.

El principio rector de diseño es **desacoplar la lógica financiera y la interfaz de usuario del medio de persistencia** mediante un adaptador polimórfico `db` con la interfaz estándar de Web Storage (`getItem`, `setItem`, `removeItem`, `key`, `length`) más una suscripción reactiva opcional (`subscribe`):

- **Modo Local (por defecto):** `db` es `window.localStorage`, almacenando cada mes bajo claves `planner-YYYY-MM`, además de `planner-categories` y `planner-cards`.
- **Modo Nube (opcional):** `Account.jsx` instancia `spaceStore` (`src/utils/sync.js`), que mantiene el estado del espacio en memoria, guarda borradores offline aislados en `localStorage` (`cloud-draft:<userId>:<spaceId>`) y sincroniza contra PostgreSQL con concurrencia optimista.

```mermaid
flowchart TD
    UI["Capa UI React: App, Header, Dashboard, BudgetPlanner, Calendar, ExpenseTracker, Reports, Backup, Reminders"]
    CTX["Capa Contexto: PlannerContext (snapshot, blocked, calendarDay, commit, addOption)"]
    DOMAIN["Motor de Dominio Puro: src/utils/planner.js (validateMonth, cents, register, removeExpense, schedule, saveSchedule, writeEntries, backup/restore)"]
    REPORTS["Reportes y Exportacion: reports.js + exportReports.js (lazy ExcelJS y jsPDF)"]
    ACC["Adaptador de Cuenta y Espacios: Account.jsx (Render Prop db + key)"]
    DB{{"Interfaz polimorfica db (getItem, setItem, removeItem, key, length, subscribe?)"}}
    LOCAL["Modo Local: window.localStorage (claves planner-YYYY-MM, planner-categories, planner-cards)"]
    STORE["Modo Nube: spaceStore en sync.js (borrador cloud-draft:uid:spaceId, revision, MAX_PAYLOAD_BYTES 4MB)"]
    SUPA["Cliente Supabase: supabase.js (Auth + API REST PostgREST)"]
    PG["PostgreSQL + RLS: planner_spaces, planner_versions, trigger planner_internal.save_version"]

    UI --> CTX
    CTX --> DOMAIN
    UI --> REPORTS
    REPORTS --> DOMAIN
    ACC -->|"inyecta db y key"| CTX
    CTX --> DB
    DB -->|"Sin sesion o Modo Local"| LOCAL
    DB -->|"Espacio activo"| STORE
    STORE -->|"Lectura/escritura de borrador"| LOCAL
    STORE -->|"api.read / api.update (concurrencia optimista)"| SUPA
    SUPA --> PG
```

---

## 2. Capas del Sistema y Módulos

### 2.1 Arranque, PWA y Bundling
- [`index.html`](../index.html) y [`src/main.jsx`](../src/main.jsx): registran el Service Worker (`virtual:pwa-register`, `registerType: 'autoUpdate'`) y cargan los estilos base ([`src/index.css`](../src/index.css)) junto al sistema visual Horizon ([`src/shell.css`](../src/shell.css)).
- [`vite.config.js`](../vite.config.js):
  - **Fragmentación de dependencias (`manualChunks`):** separa `react`/`react-dom` (`vendor-react`), `framer-motion` (`vendor-motion`), `@supabase/*` (`vendor-supabase`) y `lucide-react` (`vendor-icons`).
  - **Precache selectivo de Workbox (`globIgnores`):** excluye `exceljs`, `jspdf`, `html2canvas` y `purify` del precache del Service Worker para mantener liviana la descarga inicial de la PWA; estas librerías se cargan bajo demanda al exportar informes.
- [`.github/workflows/ci.yml`](../.github/workflows/ci.yml): pipeline de integración continua en Node 22 para ramas `main` y `develop` ejecutando `npm ci`, `npm run lint`, `npm test` y `npm run build`.

### 2.2 Proveedores Globales y Adaptador de Cuenta
- [`src/App.jsx`](../src/App.jsx): envuelve la aplicación con `ThemeProvider`, `SoundProvider` y `Account`.
  - [`src/context/ThemeContext.jsx`](../src/context/ThemeContext.jsx): persiste el tema en `planner_theme` (o detecta `prefers-color-scheme`), aplica `.dark` en `document.documentElement` y actualiza `<meta name="theme-color">`.
  - [`src/context/SoundContext.jsx`](../src/context/SoundContext.jsx): sintetiza tonos (`click`, `delete`, `success`, `scribble`) mediante Web Audio API con control de silencio.
- [`src/components/Account.jsx`](../src/components/Account.jsx): implementa un patrón *render prop* `(db, key, account)` sobre `PlannerProvider`:
  - Cambia `key` (mediante `generation.current`) cada vez que cambia el almacén activo, forzando un remontaje limpio de `PlannerProvider`.
  - Recuerda el último espacio abierto por usuario en `planner_last_space:<uid>` para reabrirlo automáticamente tras recargar con sesión activa.
  - Gestiona autenticación por correo/contraseña, creación de espacios `personal`/`family`, gestión de integrantes (`Owner`), migración inicial desde `localStorage` hacia un espacio personal vacío, restauración de versiones históricas y recuperación de contraseña (`PASSWORD_RECOVERY`, `resetPasswordForEmail`, `updateUser`).

### 2.3 Estado de Aplicación (`PlannerContext`)
- [`src/context/PlannerContext.jsx`](../src/context/PlannerContext.jsx):
  - **Snapshot y concurrencia local:** mantiene `{ raw, data, categories, cards, categoryRaw, cardRaw }`. Todas las mutaciones mensuales pasan por `commit()`, y las opciones globales (`categories`, `cards`) pasan por `addOption()`.
  - **Modo `blocked`:** si al leer desde `db` ocurre un error de parseo o falla `validateMonth`/`validateCategories`/`validateCards`, `load()` retorna `{ blocked: true, ... }`. La UI muestra una alerta y `commit()` bloquea escrituras para proteger los datos existentes.
  - **Coordinación UI de calendario (`calendarDay` / `setCalendarDay`):** compartida entre [`Reminders.jsx`](../src/components/Reminders.jsx), [`Almanac.jsx`](../src/components/Almanac.jsx), [`Dashboard.jsx`](../src/components/Dashboard.jsx) y [`Calendar.jsx`](../src/components/Calendar.jsx) para navegar directamente al día seleccionado.
  - **Suscripción a `db.subscribe`:** cuando `spaceStore` acepta datos remotos o reemplaza la copia (`refresh = true`), recarga automáticamente el `snapshot` del mes seleccionado.

### 2.4 Motor de Dominio Puro e Invariantes (`src/utils/planner.js`)
Contiene las reglas de negocio puras, independientes de React y de la red:
- **Aritmética exacta en centavos (`cents`):** todas las sumas, restas y diferencias (`totals`, `sumAmounts`, `balances`) operan en enteros (`Math.round(value * 100)`) para evitar imprecisiones de punto flotante IEEE-754.
- **Validación estricta (`validateMonth`):** valida estructura de `monthKey`, ingresos, presupuestos, metas (`goals`), categorías, tarjetas y fechas reales (`validDate` evita desbordamientos como `2026-11-31`), garantizando unicidad de IDs e invariantes referenciales:
  - Vínculo bidireccional `maturityId <-> expenseId` entre vencimientos pagados y gastos reales.
  - Vínculo `goalId` permitido únicamente cuando `expense.type === 'savings'` y la meta existe en `data.goals`.
- **Concurrencia optimista en `saveMonth` y `saveSchedule`:** verifica `db.getItem(key) === snapshot.raw` antes de escribir; si otra pestaña modificó la clave, aborta sin sobrescribir.
- **Escritura atómica con rollback (`writeEntries`):** utilizada por `restore` y `saveSchedule`. Registra el estado previo de cada clave escrita; si ocurre cualquier error (por ejemplo, almacenamiento lleno), restaura todas las claves anteriores en orden inverso.
- **Series y cuotas (`schedule` y `saveSchedule`):** soporta plazos de `2` a `60` meses en modo `'monthly'` (monto fijo) o `'installments'` (requiere tarjeta, divide el total en centavos y reparte el resto `total % count` entre las primeras cuotas). El mes actual se registra como gasto inmediato (`register`) y los meses siguientes quedan como vencimientos `pending` en el mismo día o el último día válido del mes (`lastDate`).
- **Copias de seguridad (`backup` / `restore`):** exporta e importa exclusivamente claves `planner-YYYY-MM`, `planner-categories` y `planner-cards`, ignorando claves ajenas o borradores `cloud-draft:*`.

```mermaid
stateDiagram-v2
    [*] --> VencimientoPendiente: "Calendar.addMaturity() o saveSchedule() (meses futuros)"
    VencimientoPendiente --> BorradorPago: "Calendar: clic en Registrar pago -> setExpenseToPrefill(maturity)"
    BorradorPago --> VencimientoPendiente: "Usuario cierra modal sin confirmar"
    BorradorPago --> GastoVinculado: "ExpenseTracker: register(data, expense con maturityId)"
    state GastoVinculado {
        [*] --> PagadoEnlazado
        note right of PagadoEnlazado: "maturity.status='paid', maturity.expenseId=expense.id, expense.maturityId=maturity.id"
    }
    GastoVinculado --> VencimientoPendiente: "deleteExpense(id) -> removeExpense() revierte a pending y borra expenseId"
    VencimientoPendiente --> [*]: "deleteMaturity(id) (solo si no tiene expenseId)"

    [*] --> SerieProgramada: "ExpenseTracker: addExpense(expense, 'monthly'|'installments', 2..60)"
    SerieProgramada --> PrimerPagoInmediato: "Mes 1: register() crea gasto real con seriesId y sequence"
    SerieProgramada --> VencimientoPendiente: "Meses 2..N: saveSchedule() crea vencimientos pending atomicos"

    [*] --> PagoHistoricoSinVinculo: "Dato legado: status='paid' sin expenseId"
    PagoHistoricoSinVinculo --> VencimientoPendiente: "Calendar: reopenMaturity(id)"
```

---

## 3. Sincronización en la Nube, Borradores y Seguridad PostgreSQL

### 3.1 `spaceStore` y Resolución de Conflictos
En [`src/utils/sync.js`](../src/utils/sync.js) y [`src/utils/supabase.js`](../src/utils/supabase.js):
- **Borrador offline aislado:** las ediciones locales se guardan en `localStorage` bajo `cloud-draft:<userId>:<spaceId>` junto con la `revision` base. Al completarse `api.update`, el borrador se elimina (`raw = null`).
- **Disparadores de sincronización:** debounce de `1100 ms` tras editar, polling cada `30000 ms` mientras la pestaña es visible, eventos `online` y `focus`, y botón manual «Sincronizar ahora».
- **Límite de tamaño:** `MAX_PAYLOAD_BYTES = 4_000_000` (medido en bytes UTF-8 con `TextEncoder`) antes de enviar a Supabase.
- **Resolución de conflictos:** si `remote.revision !== revision` o `api.update` devuelve `null` (0 filas actualizadas porque otra sesión incrementó la revisión), o si el estado cambió durante el envío (`payload !== sent`), el store pasa a estado `'Conflicto'` sin fusionar automáticamente. El usuario elige explícitamente **Usar la nube** (`resolve = 'remote'`) o **Conservar este borrador** (`resolve = 'local'`).

```mermaid
sequenceDiagram
    actor U as Usuario
    participant P as PlannerContext
    participant S as spaceStore (sync.js)
    participant LS as localStorage (cloud-draft)
    participant API as supabase.js (api)
    participant PG as PostgreSQL (planner_spaces)

    U->>P: Edita gasto, presupuesto o vencimiento
    P->>S: saveMonth / saveSchedule -> db.setItem(k, v)
    S->>LS: persist(next, revision) -> escribe cloud-draft:uid:spaceId
    S-->>Account: changed("Pendiente") -> programa sync en 1100ms

    Note over Account,S: Disparadores de sync: debounce 1.1s, poll 30s, focus, online o boton manual
    Account->>S: db.sync(api)
    S->>API: api.read(spaceId, revision)
    API->>PG: SELECT id, revision, members (RLS)
    PG-->>API: {id, revision, members} o null

    alt Sin acceso (null)
        S-->>Account: closed=true, changed("Sin acceso") -> vuelve a local
    else revision remota == local y hay borrador
        S->>S: validateCopy(sent) y check <= 4000000 bytes
        S->>API: api.update(spaceId, revision, {payload})
        API->>PG: UPDATE ... WHERE id=? AND revision=? (Trigger save_version)
        alt Concurrencia exitosa
            PG-->>API: {revision: revision + 1}
            S->>LS: removeItem(cloud-draft)
            S-->>Account: changed("Sincronizado")
        else Conflicto en update (0 filas)
            PG-->>API: null
            S-->>Account: changed("Conflicto")
        end
    else revision remota != local y hay borrador
        S-->>Account: changed("Conflicto") -> Usuario elige "Usar la nube" o "Conservar este borrador"
        alt resolve == "remote"
            S->>LS: accept(remote) -> borra borrador y refresca UI
        else resolve == "local"
            S->>LS: persist(payload, remote.revision) y reintenta update
        end
    end
```

### 3.2 Esquema PostgreSQL, RLS y Trigger `save_version`
Definido en [`supabase/migrations/20261216185348_planner_spaces.sql`](../supabase/migrations/20261216185348_planner_spaces.sql):
- **`public.planner_spaces`:** almacena `id`, `owner_id`, `kind` (`'personal' | 'family'`, único por titular), `members` (`uuid[]`, máximo 12 integrantes y vacío en espacios personales), `revision` y `payload` (`version = 1`, `entries` objeto, `octet_length(payload::text) <= 4000000`).
- **`public.planner_versions`:** historial de hasta 20 copias anteriores por espacio (`OFFSET 20`).
- **Seguridad en profundidad:**
  - `REVOKE ALL` por defecto y `GRANT SELECT, INSERT(kind), UPDATE(payload, members)` a `authenticated`.
  - Políticas RLS: lectura y edición para `owner_id` o usuarios en `members`; historial (`planner_versions`) visible solo para `owner_id`.
  - Trigger `BEFORE UPDATE` `planner_internal.save_version()` (`SECURITY DEFINER`, `search_path = ''`): bloquea cambios a `members` si `auth.uid() <> old.owner_id`, archiva el `payload` anterior cuando cambia, recorta a 20 versiones e incrementa `new.revision := old.revision + 1`.

---

## 4. Informes Anuales, Exportación y UX

- **Informes anuales ([`src/utils/reports.js`](../src/utils/reports.js), [`src/components/Reports.jsx`](../src/components/Reports.jsx)):**
  - `annualReport()` lee los 12 meses del año activo (más diciembre previo si se compara enero), aislando meses `'Sin datos'` o con `'Error de lectura'` sin abortar el resumen anual.
  - `summarize()` calcula la proyección de cierre (`closing = projected - extra`) extrapolando únicamente el gasto diario variable transcurrido hasta `now.getDate()` en el mes actual (excluye ahorros, pagos vinculados por `maturityId` y cuotas/series con `sequence`).
- **Exportación local ([`src/utils/exportReports.js`](../src/utils/exportReports.js)):**
  - `excelBytes()` carga `exceljs` dinámicamente y genera 3 hojas (`Resumen`, `Categorías`, `Movimientos`) con formato ARS y fórmulas reales (`SUM`, disponibles y participación).
  - `pdfBytes()` carga `jspdf` y `jspdf-autotable` dinámicamente y genera un PDF apaisado A4 en 3 secciones paginadas.
- **UX de entrada numérica y calendario:**
  - `CurrencyField` en [`src/components/BudgetPlanner.jsx`](../src/components/BudgetPlanner.jsx) edita sobre un estado local `draft` y solo confirma (`onCommit`) al perder foco (`onBlur`) o presionar `Enter`, reduciendo escrituras y sincronizaciones intermedias y diferenciando campo vacío (`''`, sin presupuesto asignado) de `0`.
  - [`src/components/Calendar.jsx`](../src/components/Calendar.jsx) soporta navegación por `calendarDay`, modales accesibles (`role="dialog"`, `aria-modal`, `Escape`) y reapertura segura únicamente de pagos históricos sin vínculo (`!m.expenseId`).

---

## 5. Estrategia de Testing

Las pruebas se ejecutan con el runner nativo de Node (`npm test` -> `node --test`):

- **[`planner.test.js`](../planner.test.js):** verifica sobre un almacenamiento simulado en memoria las invariantes del dominio (`register`/`removeExpense`, fechas límite, aritmética en centavos, detección de escritura obsoleta, rollback en `writeEntries`, reparto de cuotas en `schedule`/`saveSchedule`, copias de presupuesto, informes anuales, proyección de cierre variable, formateo de moneda y generación real de archivos `.xlsx` y `.pdf`).
- **[`cloud.test.js`](../cloud.test.js):**
  - Levanta un **PostgreSQL real embebido en WebAssembly con `@electric-sql/pglite`**, aplica la migración SQL real de Supabase y verifica aislamiento por RLS entre titular, familiar, tercero y rol `anon`, bloqueo de mutación de `members` por no-titulares, incremento atómico de `revision` y retención de `planner_versions`.
  - Prueba `spaceStore` y `upcoming`: aislamiento de borradores por cuenta/espacio, recuperación tras error de red, detección y resolución de conflictos (`remote`/`local`), cambios concurrentes durante `api.update` y rechazo de payloads mayores a `4_000_000` bytes sin invocar `api.update`.

---

## 6. Requisitos, Variables de Entorno y Comandos

### Requisitos previos
- Node.js 18+ (CI ejecuta Node 22) y npm 9+.

### Variables de entorno (`.env.local`, plantilla en [`.env.example`](../.env.example))
El cliente de [`src/utils/supabase.js`](../src/utils/supabase.js) admite sobrescribir el proyecto Supabase mediante:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

*(Nunca utilizar claves `service_role` ni secretos privados en el frontend.)*

### Comandos principales
```bash
npm install       # Instalar dependencias
npm run dev       # Servidor de desarrollo Vite (http://localhost:5173)
npm test          # Pruebas unitarias de dominio, sincronización y políticas SQL (PGlite)
npm run lint      # Análisis estático con ESLint
npm run build     # Compilación de producción y generación del Service Worker PWA
npm run preview   # Vista previa local del build de producción
```
