# Arquitectura Técnica — PresupuestApp (`presupuest-app`)

Este documento describe la arquitectura, el flujo de entrada y autenticación, las invariantes de dominio, la sincronización en la nube con Supabase, el endurecimiento de seguridad PostgreSQL/HTTP y la estrategia de pruebas de `presupuest-app`.

---

## 1. Visión General (Big Picture)

`presupuest-app` es una SPA/PWA construida con **React 19**, **Vite 7** y **Tailwind CSS v4**, respaldada por **Supabase (Auth con OAuth PKCE + PostgreSQL RLS)** y compatible con operación offline y **Modo Local opcional**.

El principio rector de diseño es **desacoplar la lógica financiera y la interfaz de usuario del medio de persistencia** mediante un adaptador polimórfico `db` con la interfaz estándar de Web Storage (`getItem`, `setItem`, `removeItem`, `key`, `length`) más una suscripción reactiva opcional (`subscribe`):

- **Entrada y Modo Nube por cuenta (flujo principal):** Al ingresar sin sesión activa, la app presenta [`Landing.jsx`](../src/components/Landing.jsx) con acceso mediante **Google OAuth (PKCE)** o correo/contraseña. Tras autenticarse, [`Account.jsx`](../src/components/Account.jsx) abre o crea automáticamente el espacio personal del usuario e instancia `spaceStore` ([`src/utils/sync.js`](../src/utils/sync.js)), que mantiene borradores offline aislados en `localStorage` (`cloud-draft:<userId>:<spaceId>`) y sincroniza contra PostgreSQL con concurrencia optimista.
- **Modo Local (opcional):** Disponible sin cuenta desde la portada (`"Probar en modo local"`), como respaldo temporal ante fallos de red (`localOverride`) o alternando desde el menú de cuenta (`"Volver a datos locales"`). En este modo `db` es directamente `window.localStorage`, almacenando cada mes bajo claves `planner-YYYY-MM`, además de `planner-categories` y `planner-cards`.

```mermaid
flowchart TD
    ENTRY["Entrada: Landing.jsx (sin sesion) o Pantalla de carga (authReady)"]
    AUTH["Autenticacion y Bootstrap: Account.jsx + account/* + auth.js (PKCE, resolveDefaultSpace, hasLocalPlannerData)"]
    FB["Feedback y PWA: FeedbackContext (toasts, ConfirmDialog) + PwaInstallContext + InstallPrompt"]
    UI["Capa UI React: App, Header, Dashboard (lazy Calendar/BudgetPlanner), ExpenseTracker, lazy Reports, Backup, Reminders"]
    CTX["Capa Contexto: PlannerContext (snapshot, blocked, calendarDay, commit, CRUD tarjetas/categorias/series)"]
    DOMAIN["Motor de Dominio Puro: src/utils/planner.js (validateMonth, cents, register, editMaturity, scheduleMaturities, removeSeriesPending, renameCardInDb)"]
    UTIL["Helpers puros: reminders.js (horarios/frecuencias) + pwa.js (standalone/cooldown)"]
    REPORTS["Reportes y Exportacion: reports.js + exportReports.js + xlsx.js (lazy fflate y jsPDF)"]
    DB{{"Interfaz polimorfica db (getItem, setItem, removeItem, key, length, subscribe?)"}}
    LOCAL["Modo Local opcional: window.localStorage (planner-YYYY-MM, planner-categories, planner-cards)"]
    STORE["Modo Nube por cuenta: spaceStore en sync.js (cloud-draft, cuarentena corrupta, auto-merge base, 4MB)"]
    SUPA["Cliente Supabase: supabase.js (Auth PKCE + PostgREST + RPCs familia/notificaciones)"]
    API["Serverless Vercel: api/due-reminders.js (Brevo) + api/ai_assistant.py (Python/LangChain/Gemini)"]
    PG["PostgreSQL + RLS: planner_spaces, planner_versions, planner_invites, notification_preferences, maturity_email_logs, ai_usage_daily"]

    ENTRY --> AUTH
    FB --> UI
    AUTH -->|"inyecta db, key, account, author y uid"| CTX
    UI --> CTX
    UI --> UTIL
    CTX --> DOMAIN
    UI --> REPORTS
    REPORTS --> DOMAIN
    CTX --> DB
    DB -->|"Invitado o localOverride"| LOCAL
    DB -->|"Espacio activo (por defecto con sesion)"| STORE
    STORE -->|"Borrador offline y clearAccountDrafts"| LOCAL
    STORE -->|"api.read / api.update / api.leave"| SUPA
    SUPA --> PG
    API --> PG
```

---

## 2. Flujo de Entrada, Autenticación y Bootstrap de Cuenta

### 2.1 Espera de sesión inicial, Portada y OAuth Google PKCE
Definido entre [`src/components/Account.jsx`](../src/components/Account.jsx), [`src/components/Landing.jsx`](../src/components/Landing.jsx), [`src/utils/auth.js`](../src/utils/auth.js) y [`src/utils/supabase.js`](../src/utils/supabase.js):

1. **Barrera `authReady`:** `Account.jsx` muestra una pantalla neutra (`"Cargando PresupuestApp…"`) hasta que `supabase.auth.onAuthStateChange` emite su primer evento (`INITIAL_SESSION`). Esto evita parpadeos de la portada cuando ya existe sesión activa o durante el intercambio de código PKCE.
2. **Portada concisa (`Landing.jsx`):** Cuando `!user && !guestLocal`, renderiza la portada con:
   - Resumen de capacidades (`#funciones`: 6 tarjetas en grilla 3×2 cubriendo presupuesto proyectado, calendario con vencimientos recurrentes y cuotas, recordatorios a medida, informes Excel/PDF, espacios personal/familiar e instalación PWA en el dispositivo).
   - Garantías de privacidad y seguridad (`#seguridad`: minimización de datos sin conexión bancaria, aislamiento RLS, OAuth PKCE + CSP y exportación/copias bajo control del usuario).
   - Tarjeta de acceso con formulario inyectado desde `Account.jsx` (`Login`: botón **Continuar con Google** + formulario de correo/contraseña y recuperación) y botón secundario **Probar en modo local (sin cuenta)** (`guestLocal = true`).
   - Iconografía exclusivamente local (`lucide-react` y SVG inline `GoogleIcon`), sin cargar avatares remotos de terceros para preservar la política CSP `img-src 'self'`.
3. **Google OAuth PKCE y manejo de errores:**
   - [`src/utils/supabase.js`](../src/utils/supabase.js) configura `flowType: 'pkce'`, `detectSessionInUrl: true`, `persistSession: true` y `autoRefreshToken: true`.
   - `googleOAuthOptions(origin)` en [`src/utils/auth.js`](../src/utils/auth.js) fija `redirectTo: origin` y `queryParams: { prompt: 'select_account' }` para permitir elegir cuenta en cada acceso.
   - `readOAuthCallbackError(search, hash)` interpreta errores devueltos en query o fragmento (`?error=access_denied`, `#error=...`) y `Account.jsx` limpia los parámetros de la barra de direcciones mediante `window.history.replaceState({}, '', window.location.pathname)` manteniendo el mensaje visible en pantalla.
   - `displayAccountName(user)` y `authProviderLabel(user)` identifican en el menú de cuenta si la sesión proviene de `Google` o `Correo` sin requerir llamadas extra.

### 2.2 Auto-apertura / Auto-creación del Espacio Personal y Migración Local
1. **Bootstrap automático (`resolveDefaultSpace`):** Al autenticarse un usuario (`uid`), mientras `localOverride` sea `false` y no se haya abierto ya esa cuenta (`autoOpenedUid`), `Account.jsx` consulta `api.list()` y llama a `resolveDefaultSpace(spaces, uid, readLastSpace(uid))`:
   - Si existe un último espacio recordado en `planner_last_space:<uid>` presente en la lista, intenta abrirlo con `api.read(id)`.
   - Si no existe o perdió acceso, busca su espacio `'personal'` (`owner_id === uid && kind === 'personal'`).
   - Si todavía no tiene espacio personal, ejecuta `api.create('personal')`. Ante una posible condición de carrera (por ejemplo, dos pestañas iniciando sesión simultáneamente contra el índice único `(owner_id, kind)`), captura el error, reconsulta `api.list()` y abre el espacio personal recién creado.
   - Si la carga falla por red, muestra una pantalla de recuperación con **Reintentar**, **Usar modo local temporalmente** (`localOverride = true`) y **Cerrar sesión**.
2. **Banner de migración no destructiva (`hasLocalPlannerData`):**
   - `hasLocalPlannerData(localStorage)` detecta si existen claves financieras reales (`planner-YYYY-MM`, `planner-categories`, `planner-cards`), ignorando claves de interfaz (`planner_theme`) o borradores (`cloud-draft:*`).
   - Cuando el espacio personal del usuario está vacío (`!Object.keys(db.payload.entries).length`) y existen datos locales previos, `Account.jsx` muestra un banner para copiarlos a la nube (`db.replace(backup(localStorage))`) sin borrar los originales del navegador.

```mermaid
flowchart TD
    START["Inicio de App -> Account.jsx"] --> READY{"authReady == true?"}
    READY -->|"No (espera INITIAL_SESSION)"| SPLASH["Pantalla neutra: Cargando PresupuestApp"]
    READY -->|"Si: onAuthStateChange"| SESSION{"Hay sesion activa (user)?"}

    SESSION -->|"No"| OAUTH_ERR["readOAuthCallbackError y limpia URL"]
    OAUTH_ERR --> GUEST{"guestLocal == true?"}
    GUEST -->|"No (por defecto)"| LANDING["Landing.jsx: Resumen, Seguridad, Google OAuth PKCE o Correo"]
    LANDING -->|"Probar en modo local"| LOCAL_GUEST["Modo Local invitado: db = localStorage"]
    LANDING -->|"Google signInWithOAuth PKCE"| GOOGLE["Redireccion Google -> callback a origin"]
    GOOGLE -->|"Retorno con code o error"| READY
    LANDING -->|"Email y password"| SESSION
    GUEST -->|"Si"| LOCAL_GUEST

    SESSION -->|"Si (uid disponible)"| OVERRIDE{"localOverride == true?"}
    OVERRIDE -->|"Si"| LOCAL_USER["Modo Local temporal con sesion"]
    OVERRIDE -->|"No"| BOOT["Bootstrap: api.list y resolveDefaultSpace"]

    BOOT --> DECIDE{"Espacio objetivo"}
    DECIDE -->|"lastSpace o personal"| READ["api.read(id) -> instancia spaceStore"]
    DECIDE -->|"Sin personal"| CREATE["api.create('personal') con fallback si ya existe"]
    CREATE --> READ
    BOOT -->|"Fallo de red"| ERR_SCREEN["Pantalla de error: Reintentar / Modo local / Cerrar sesion"]

    READ --> MIG{"Personal vacio y hasLocalPlannerData?"}
    MIG -->|"Si"| BANNER["Banner migracion: db.replace(backup(localStorage))"]
    MIG -->|"No"| APP["PlannerProvider(db, key) + sync automatico"]
    BANNER --> APP
```

---

## 3. Capas del Sistema y Módulos

### 3.1 Arranque, PWA, Instalación y Bundling
- [`index.html`](../index.html) y [`src/main.jsx`](../src/main.jsx): registran el Service Worker (`virtual:pwa-register`, `registerType: 'autoUpdate'`), cargan iconos PNG reales para PWA e iOS (`apple-touch-icon.png` 180×180, `pwa-192x192.png`, `pwa-512x512.png`, `pwa-maskable.png`) y los estilos base ([`src/index.css`](../src/index.css), resets dentro de `@layer base`) junto al sistema visual Horizon ([`src/shell.css`](../src/shell.css)).
- **Flujo de instalación PWA ([`src/utils/pwa.js`](../src/utils/pwa.js), [`src/context/PwaInstallContext.jsx`](../src/context/PwaInstallContext.jsx), [`src/components/InstallPrompt.jsx`](../src/components/InstallPrompt.jsx)):** detecta modo `standalone` (`matchMedia`, `navigator.standalone`, `android-app://`), plataforma (`ios`/`android`/`desktop`), captura `beforeinstallprompt`/`appinstalled` y persiste descartes temporales de 14 días (`presupuestapp_install_dismissed`). Si la app no está instalada, muestra un popup flotante no invasivo con estética Horizon (sin backdrop), un botón **«Instalar aplicación»** en el menú de cuenta (modo local y con sesión) y una tarjeta dedicada en [`Landing.jsx`](../src/components/Landing.jsx); cuando no existe prompt nativo, abre un diálogo de guía paso a paso con estética Horizon.
- **Optimización de carga (`LazyMotion` + `React.lazy`):** [`src/App.jsx`](../src/App.jsx) envuelve la UI en `<LazyMotion features={domAnimation} strict>` (usando `m.*`) y aplica code-splitting con `React.lazy` + `Suspense` para `Reports`, `BudgetPlanner` y `Calendar`.
- [`vite.config.js`](../vite.config.js):
  - **Fragmentación de dependencias (`manualChunks`):** separa `react`/`react-dom` (`vendor-react`), `framer-motion` (`vendor-motion`), `@supabase/*` (`vendor-supabase`), `lucide-react` (`vendor-icons`) y todos los paquetes de exportación bajo prefijo `export-*`.
  - **Precache selectivo de Workbox (`globIgnores`):** excluye todos los chunks `export-*.js` (`export-xlsx`, `export-pdf`, `export-pdf-canvas`, `export-pdf-purify`, `export-pdf-canvg`) del precache del Service Worker para mantener liviana la descarga inicial de la PWA; estas librerías se cargan bajo demanda al exportar informes.
- [`.github/workflows/ci.yml`](../.github/workflows/ci.yml): pipeline de integración continua en Node 22 para ramas `main` y `develop` ejecutando `npm ci`, `npm run lint`, `npm test` y `npm run build`.

### 3.2 Proveedores Globales y Adaptador de Cuenta
- [`src/App.jsx`](../src/App.jsx): encadena `ThemeProvider` → `FeedbackProvider` → `PwaInstallProvider` → `LazyMotion` → `Account` → `PlannerProvider`.
  - [`src/context/ThemeContext.jsx`](../src/context/ThemeContext.jsx): persiste el tema en `planner_theme` (o detecta `prefers-color-scheme`), aplica `.dark` en `document.documentElement` y actualiza `<meta name="theme-color">`.
  - [`src/context/FeedbackContext.jsx`](../src/context/FeedbackContext.jsx): provee `toast()` no bloqueante y `confirm()` accesible (`role="alertdialog"`, *focus trap*, `Escape`, bloqueo de scroll y restauración de foco), eliminando todos los diálogos nativos `window.alert`/`window.confirm`.
- [`api/due-reminders.js`](../api/due-reminders.js) y [`api/_email.js`](../api/_email.js): función serverless en Vercel (expone `createHandler` y `sendBrevoEmail` para pruebas) que envía resúmenes diarios de vencimientos pendientes mediante la API HTTP de Brevo (`POST https://api.brevo.com/v3/smtp/email`), aísla fallos por destinatario, sanitiza cabeceras (`sanitizeHeaderText`), usa timeout de 15 s y aplica rate limit atómico (`claim_test_email_slot`, 5 minutos) al correo de prueba autenticado.
- [`api/ai_assistant.py`](../api/ai_assistant.py) y [`api/_ai_core.py`](../api/_ai_core.py): función serverless Python en Vercel con **LangChain (`langchain-google-genai`) + Pydantic v2** sobre `gemini-3.5-flash-lite` para `diagnose`, `parse-expense` y `scan-receipt` (multimodal). Exige JWT válido de Supabase, aplica cuota diaria atómica (`claim_ai_quota` en PostgreSQL) y sanea salidas estructuradas contra los catálogos reales del usuario.
- [`src/components/Account.jsx`](../src/components/Account.jsx) (modularizado con [`src/components/account/AuthLoginForm.jsx`](../src/components/account/AuthLoginForm.jsx), [`FamilyPeople.jsx`](../src/components/account/FamilyPeople.jsx) y [`AccountBanners.jsx`](../src/components/account/AccountBanners.jsx)): implementa un patrón *render prop* `(db, key, account, author, userId)` sobre `PlannerProvider` y `Header`/`Reminders` (evitando listeners de auth duplicados):
  - Cambia `key` (mediante `generation.current`) cada vez que cambia el almacén activo, forzando un remontaje limpio de `PlannerProvider`.
  - Recuerda el último espacio abierto por usuario en `planner_last_space:<uid>` para reabrirlo automáticamente tras recargar con sesión activa.
  - Gestiona autenticación por Google OAuth PKCE o correo/contraseña, creación de espacios `personal`/`family`, gestión de integrantes e invitaciones, abandono voluntario (`api.leave`), limpieza selectiva de borradores (`clearAccountDrafts`, reiniciando `autoOpenedUid` y disparando `retryTick` para reabrir el espacio limpio), migración desde `localStorage`, restauración de versiones históricas, recuperación de contraseña, botón de instalación PWA y cierre de sesión local o global.

### 3.3 Estado de Aplicación (`PlannerContext`)
- [`src/context/PlannerContext.jsx`](../src/context/PlannerContext.jsx):
  - **Snapshot y concurrencia local:** mantiene `{ raw, data, categories, cards, categoryRaw, cardRaw }`. Todas las mutaciones mensuales pasan por `commit()`, y las opciones globales (`categories`, `cards`) pasan por `addOption()`.
  - **Modo `blocked`:** si al leer desde `db` ocurre un error de parseo o falla `validateMonth`/`validateCategories`/`validateCards`, `load()` retorna `{ blocked: true, ... }`. La UI muestra una alerta y `commit()` bloquea escrituras para proteger los datos existentes.
  - **Coordinación UI de calendario (`calendarDay` / `setCalendarDay`):** compartida entre [`Reminders.jsx`](../src/components/Reminders.jsx), [`Almanac.jsx`](../src/components/Almanac.jsx), [`Dashboard.jsx`](../src/components/Dashboard.jsx) y [`Calendar.jsx`](../src/components/Calendar.jsx) para navegar directamente al día seleccionado.
  - **Suscripción a `db.subscribe`:** cuando `spaceStore` acepta datos remotos o reemplaza la copia (`refresh = true`), recarga automáticamente el `snapshot` del mes seleccionado.

### 3.4 Motor de Dominio Puro e Invariantes (`src/utils/planner.js`)
Contiene las reglas de negocio puras, independientes de React y de la red:
- **Aritmética exacta en centavos (`cents`):** todas las sumas, restas y diferencias (`totals`, `sumAmounts`, `balances`) operan en enteros (`Math.round(value * 100)`) para evitar imprecisiones de punto flotante IEEE-754.
- **Validación estricta (`validateMonth`):** valida estructura de `monthKey`, ingresos, presupuestos, metas (`goals`), categorías, tarjetas y fechas reales (`validDate` evita desbordamientos como `2026-11-31`), garantizando unicidad de IDs e invariantes referenciales:
  - Vínculo bidireccional `maturityId <-> expenseId` entre vencimientos pagados y gastos reales.
  - Vínculo `goalId` permitido únicamente cuando `expense.type === 'savings'` y la meta existe en `data.goals`.
- **Concurrencia optimista en `saveMonth` y `saveSchedule`:** verifica `db.getItem(key) === snapshot.raw` antes de escribir; si otra pestaña modificó la clave, aborta sin sobrescribir.
- **Escritura atómica con rollback (`writeEntries`):** utilizada por `restore` y `saveSchedule`. Registra el estado previo de cada clave escrita; si ocurre cualquier error (por ejemplo, almacenamiento lleno), restaura todas las claves anteriores en orden inverso.
- **Series, vencimientos recurrentes y mantenimiento multi-mes:**
  - `schedule` / `saveSchedule`: soporta plazos de `2` a `60` meses en modo `'monthly'` (monto fijo) o `'installments'` (requiere tarjeta, divide el total en centavos y reparte el resto `total % count` entre las primeras cuotas). El mes actual se registra como gasto inmediato (`register`) y los meses siguientes quedan como vencimientos `pending` en el mismo día o el último día válido del mes (`lastDate`).
  - `scheduleMaturities` / `saveMaturitySchedule`: programa de `2` a `60` vencimientos mensuales pendientes con `seriesId` compartido y `sequence` (`Mes 1/N..N/N`), ajustando fin de mes y escribiendo todos los meses atómicamente.
  - `editMaturity`: edita servicio, monto, tipo y fecha dentro del mes únicamente sobre vencimientos pendientes sin vínculo de pago.
  - `removeSeriesPending`: elimina vencimientos `pending` de una serie desde el mes seleccionado en adelante conservando pagos ya registrados (aborta sin escrituras parciales si algún mes futuro está corrupto).
  - `renameCardInDb`: renombra atómicamente un alias de tarjeta (sin números, único) en `planner-cards` y en gastos/vencimientos de todos los meses.
  - `paymentMethod`: campo validado en `expenses` y `maturities` (`cash`, `transfer`, `qr`, `debit`, `credit`, `auto_debit`, `other`) y exportado bajo la columna `Medio de pago`.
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

## 4. Sincronización en la Nube, Seguridad PostgreSQL y Cabeceras HTTP

### 4.1 `spaceStore`, Recuperación de Borradores y Auto-merge por Clave
En [`src/utils/sync.js`](../src/utils/sync.js) y [`src/utils/supabase.js`](../src/utils/supabase.js):
- **Borrador offline aislado y recuperación ante corrupción:** las ediciones locales se guardan en `localStorage` bajo `cloud-draft:<userId>:<spaceId>` junto con `revision` y un mapa `base` de las claves modificadas localmente desde la última sincronización. Si el borrador local está corrupto o inválido, `spaceStore` lo resguarda en `cloud-draft-corrupt:<userId>:<spaceId>`, limpia la clave rota, activa `recoveredCorruptDraft` y continúa con la copia válida de la nube.
- **Códigos de estado estructurados:** `subscribe(fn)` emite `(status, refresh, code)` y `db.statusCode` expone `'synced' | 'pending' | 'conflict' | 'error' | 'no_access'` para controlar con precisión el indicador y botón «Sincronizar» en la UI.
- **Limpieza selectiva (`clearAccountDrafts`):** elimina exclusivamente `cloud-draft:<userId>:*`, `cloud-draft-corrupt:<userId>:*` y `planner_last_space:<userId>` para la cuenta activa, sin borrar borradores de otros usuarios ni los datos locales `planner-YYYY-MM`.
- **Disparadores de sincronización:** debounce de `1100 ms` tras editar, polling cada `30000 ms` mientras la pestaña es visible, eventos `online` y `focus`, y botón manual «Sincronizar ahora».
- **Límite de tamaño:** `MAX_PAYLOAD_BYTES = 4_000_000` (medido en bytes UTF-8 con `TextEncoder`) antes de enviar a Supabase.
- **Auto-merge y resolución de conflictos:** cuando `remote.revision !== revision` y existe un borrador con `base`, `tryMergeEntries(base, localEntries, remoteEntries)` fusiona automáticamente cambios en claves/meses disjuntos (incluidos borrados) y reintenta `api.update` en el mismo ciclo con `refresh = true`. Si ambos dispositivos modificaron la misma clave, o tras un `replace()` completo (`base = null`), pasa a estado `'Conflicto'` para que el usuario elija explícitamente **Usar la nube** (`resolve = 'remote'`) o **Conservar este borrador** (`resolve = 'local'`).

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

### 4.2 Esquema PostgreSQL, RLS y Endurecimiento (`20261218140500_security_hardening.sql`)
Definido en [`supabase/migrations/20261216185348_planner_spaces.sql`](../supabase/migrations/20261216185348_planner_spaces.sql) y endurecido en [`supabase/migrations/20261218140500_security_hardening.sql`](../supabase/migrations/20261218140500_security_hardening.sql):

- **`public.planner_spaces`:** almacena `id`, `owner_id`, `kind` (`'personal' | 'family'`, único por titular), `members` (`uuid[]`, máximo 12 integrantes y vacío en espacios personales), `revision` y `payload` (`version = 1`, `entries` objeto, `octet_length(payload::text) <= 4000000`).
- **`public.planner_versions`:** historial de hasta 20 copias anteriores por espacio (`OFFSET 20`).
- **Privilegios mínimos y RLS:**
  - `REVOKE ALL` por defecto y `GRANT SELECT, INSERT(kind), UPDATE(payload, members)` a `authenticated`.
  - Lectura y edición en `planner_spaces` para `owner_id` o usuarios en `members`; historial (`planner_versions`) visible solo para `owner_id`.
- **Controles de endurecimiento en servidor:**
  - **Validación estructural de `payload` (`planner_internal.valid_payload_entries`):** función `IMMUTABLE` (`search_path = ''`, acceso revocado a roles cliente) invocada por `save_version()`. Rechaza claves arbitrarias en `payload->'entries'` y exige que `planner-cards`/`planner-categories` sean `array` y `planner-YYYY-MM` sean `object`.
  - **Integridad de `members`:** `save_version()` prohíbe incluir a `old.owner_id` dentro de `new.members` y rechaza UUIDs duplicados (`count(distinct x) <> cardinality(new.members)`).
  - **Protección anti-ráfaga del historial:** `save_version()` solo inserta un snapshot previo en `planner_versions` si no existe otro guardado para ese `space_id` en los últimos `30 seconds`, impidiendo desplazar las 20 versiones útiles con actualizaciones seguidas.
  - **Abandono voluntario controlado (`public.leave_family_space(uuid)`):** función RPC (`SECURITY DEFINER`, `search_path = ''`, ejecutable por `authenticated`) que activa la bandera transaccional `planner.leaving = 'on'` y remueve exclusivamente a `auth.uid()` de `members` en un espacio `'family'` sin alterar `payload`. Fuera de esa RPC, `save_version()` sigue bloqueando toda mutación de `members` por no-titulares.
- **Migraciones incrementales posteriores:**
  - [`20261218164500_family_invites.sql`](../supabase/migrations/20261218164500_family_invites.sql): tabla `planner_invites` (solo `token_hash` SHA-256, vencimiento de 72 h) y RPCs `create_family_invite`, `accept_family_invite`, `revoke_family_invite` y `decline_family_invite`.
  - [`20261218170500_member_profiles.sql`](../supabase/migrations/20261218170500_member_profiles.sql): RPC `space_member_profiles(uuid)` que expone únicamente `id`, `display_name` e `is_owner` sin correos completos.
  - [`20261218181500_email_due_notifications.sql`](../supabase/migrations/20261218181500_email_due_notifications.sql): tabla `notification_preferences` (con validación de zona horaria), registro anti-duplicado `maturity_email_logs` y RPC `due_maturities_to_notify` exclusiva de `service_role`.
  - [`20261221000000_email_due_hardening.sql`](../supabase/migrations/20261221000000_email_due_hardening.sql): columna `last_test_email_at` (protegida por privilegios de columna), políticas RLS con `(select auth.uid())`, función `planner_internal.safe_date` en `due_maturities_to_notify` y RPC atómica `claim_test_email_slot` para rate limit de correos de prueba.

### 4.3 Cabeceras HTTP y Política de Seguridad
Configuradas en [`public/_headers`](../public/_headers) (Cloudflare Pages / Netlify) y [`vercel.json`](../vercel.json), y detalladas junto al checklist operativo en [`docs/SECURITY.md`](./SECURITY.md):
- `Content-Security-Policy`: `default-src 'self'`, `script-src 'self'`, `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com`, `font-src 'self' https://fonts.gstatic.com`, `img-src 'self' data: blob:`, `connect-src 'self' https://*.supabase.co wss://*.supabase.co`, `worker-src 'self'`, `manifest-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `upgrade-insecure-requests`.
- `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()` y `Strict-Transport-Security: max-age=31536000; includeSubDomains`.

---

## 5. Informes Anuales, Exportación y UX

- **Informes anuales ([`src/utils/reports.js`](../src/utils/reports.js), [`src/components/Reports.jsx`](../src/components/Reports.jsx)):**
  - `annualReport()` lee los 12 meses del año activo (más diciembre previo si se compara enero), aislando meses `'Sin datos'` o con `'Error de lectura'` sin abortar el resumen anual.
  - `summarize()` calcula la proyección de cierre (`closing = projected - extra`) extrapolando únicamente el gasto diario variable transcurrido hasta `now.getDate()` en el mes actual (excluye ahorros, pagos vinculados por `maturityId` y cuotas/series con `sequence`).
- **Exportación local ([`src/utils/exportReports.js`](../src/utils/exportReports.js)):**
  - `excelBytes()` usa el generador OOXML local [`src/utils/xlsx.js`](../src/utils/xlsx.js) con `fflate` (cargado dinámicamente) y genera 3 hojas (`Resumen`, `Categorías`, `Movimientos`) con formato ARS, texto literal `inlineStr` y fórmulas reales (`SUM`, disponibles y participación).
  - `pdfBytes()` carga `jspdf` y `jspdf-autotable` dinámicamente y genera un PDF apaisado A4 en 3 secciones paginadas.
- **UX de entrada numérica, calendario, movimientos y recordatorios:**
  - `CurrencyField` en [`src/components/BudgetPlanner.jsx`](../src/components/BudgetPlanner.jsx) edita sobre un estado local `draft` y solo confirma (`onCommit`) al perder foco (`onBlur`) o presionar `Enter`, reduciendo escrituras y sincronizaciones intermedias y diferenciando campo vacío (`''`, sin presupuesto asignado) de `0`.
  - [`src/components/Calendar.jsx`](../src/components/Calendar.jsx) soporta navegación por `calendarDay`, modales accesibles (`role="dialog"`, `aria-modal`, clic en backdrop, `Escape`, bloqueo de scroll y restauración de foco), edición inline de vencimientos pendientes, alta recurrente mensual (2–60 meses), eliminación de serie pendiente y reapertura segura únicamente de pagos históricos sin vínculo (`!m.expenseId`).
  - [`src/components/MonthlyTools.jsx`](../src/components/MonthlyTools.jsx) permite crear, renombrar/editar y quitar alias de tarjeta y categorías personalizadas (protegiendo las 10 categorías base).
  - [`src/components/ExpenseTracker.jsx`](../src/components/ExpenseTracker.jsx) integra selección de `paymentMethod`, buscador normalizado sin tildes y filtros combinados por categoría, tarjeta y persona (`addedBy`) con conteo y subtotal filtrado.
  - [`src/utils/reminders.js`](../src/utils/reminders.js) y [`src/components/Reminders.jsx`](../src/components/Reminders.jsx) gestionan recordatorios locales configurables: **«Cargá tus gastos de hoy»** (hora, frecuencia diaria/lun-vie/cada 2 días/semanal/días personalizados y prueba inmediata) y **aviso de vencimientos próximos** con ventana de `0, 1, 2, 3, 5 o 7` días (`upcoming(db, now, daysAhead)`), deduplicación diaria y fallback toast si no hay permiso nativo, además del bloque de avisos diarios por correo para usuarios con sesión.

---

## 6. Estrategia de Testing

Las pruebas se ejecutan con el runner nativo de Node (`npm test` -> `node --test`, **48 tests**):

- **[`api.test.js`](../api.test.js):** verifica mediante `createHandler` y `sendBrevoEmail` (con mocks de Supabase y `fetch`) autorización por `CRON_SECRET`, aislamiento de fallos por destinatario en el cron, formato y manejo de errores HTTP de Brevo, validación de JSON malformado (`400`), JWT (`401`), cooldown (`429`), envío exclusivo a `user.email` y método `405`.
- **[`planner.test.js`](../planner.test.js):** verifica sobre un almacenamiento simulado en memoria las invariantes del dominio (`register`/`removeExpense`, `editMaturity`, `scheduleMaturities`/`saveMaturitySchedule`, `removeSeriesPending`, `renameCardInDb`, `paymentMethod`, fechas límite, aritmética en centavos, rollback en `writeEntries`, copias de presupuesto, informes anuales, proyección de cierre variable, formateo de moneda, validación estructural del `.xlsx` generado por `fflate`/`xlsx.js` y generación real de PDF).
- **[`cloud.test.js`](../cloud.test.js):**
  - Levanta un **PostgreSQL real embebido en WebAssembly con `@electric-sql/pglite`**, aplica las 5 migraciones reales ([`20261216185348_planner_spaces.sql`](../supabase/migrations/20261216185348_planner_spaces.sql) hasta [`20261221000000_email_due_hardening.sql`](../supabase/migrations/20261221000000_email_due_hardening.sql)) y verifica aislamiento por RLS, invitaciones SHA-256, `space_member_profiles`, preferencias de correo, tolerancia de `due_maturities_to_notify` ante fechas imposibles (`2026-02-31`), `claim_test_email_slot`, anti-ráfaga en `planner_versions` y `leave_family_space`.
  - Prueba `spaceStore`, `upcoming` (ventana configurable `0..7` días) y `clearAccountDrafts`: recuperación de borradores corruptos (`cloud-draft-corrupt:*`), códigos de estado estructurados, auto-merge por clave disjunta (`tryMergeEntries`), conflictos reales y tras `replace()`, y límite de `4_000_000` bytes.
  - Prueba [`src/utils/auth.js`](../src/utils/auth.js), [`api/_email.js`](../api/_email.js) (escape HTML y sanitización de `subject`), [`src/utils/reminders.js`](../src/utils/reminders.js) (migración, frecuencias, horarios y deduplicación diaria) y [`src/utils/pwa.js`](../src/utils/pwa.js) (detección `standalone`, plataforma, cooldown de 14 días y visibilidad del popup).

---

## 7. Requisitos, Variables de Entorno y Comandos

### Requisitos previos
- Node.js 18+ (CI ejecuta Node 22) y npm 9+.

### Variables de entorno (`.env.local`, plantilla en [`.env.example`](../.env.example))
El cliente de [`src/utils/supabase.js`](../src/utils/supabase.js) admite sobrescribir el proyecto Supabase mediante:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

*(Nunca utilizar claves `service_role` ni secretos privados como el `Client Secret` de Google OAuth en el frontend; el proveedor Google OAuth se configura únicamente en Supabase Auth.)*

### Comandos principales
```bash
npm install       # Instalar dependencias
npm run dev       # Servidor de desarrollo Vite (http://localhost:5173)
npm test          # Pruebas unitarias de dominio, auth, sync y políticas SQL (PGlite)
npm run lint      # Análisis estático con ESLint
npm run build     # Compilación de producción y generación del Service Worker PWA
npm run preview   # Vista previa local del build de producción
```
