# 📒 PresupuestApp

> Organizá tus finanzas personales con estilo — un tablero visual e intuitivo para el control mensual de gastos.

---

## 📌 ¿Qué es esta aplicación?

**PresupuestApp** reúne el saldo disponible, los vencimientos y el presupuesto por categoría en un resumen adaptable a escritorio y celular. Tocá una fecha para agregar un vencimiento, el ícono del ojo para ocultar el saldo o el mes para cambiar de período.

**Problema que resuelve:**
- ¿No sabés a dónde se va tu dinero cada mes?
- ¿Olvidás vencimientos de servicios y pagos fijos?
- ¿Necesitás visualizar rápido cómo se distribuye tu presupuesto?

Esta app te da un lugar centralizado para registrar, clasificar y anticipar todos tus gastos.

---

## ✨ Características principales

| Funcionalidad | Descripción |
|---|---|
| 💸 **Registro de gastos y medios de pago** | Registrá gastos con monto, categoría, tipo, fecha y medio de pago (efectivo, transferencia, QR, débito, crédito o débito automático) |
| 🔎 **Buscador y filtros combinados** | Filtrá movimientos sin importar tildes ni mayúsculas por concepto, categoría, tarjeta o persona en espacios familiares |
| 🗂️ **Categorías y tarjetas** | Organizá por categorías base o personalizadas (editables y eliminables) y alias de tarjeta editables sin guardar números |
| 📅 **Calendario y vencimientos recurrentes** | Visualizá vencimientos en calendario interactivo, editalos, programalos mensualmente (2 a 60 meses) o eliminá toda la serie pendiente |
| 🔔 **Recordatorios configurables** | Configurá «Cargá tus gastos de hoy» (hora, frecuencia y días personalizados) y avisos anticipados de vencimientos (0 a 7 días) |
| 🔄 **Conversión de vencimientos** | Convertí un vencimiento directamente en un gasto registrado |
| 📲 **App descargable (PWA)** | Popup y guía con estética Horizon para instalarla en celular o escritorio, disponible también en el menú de cuenta y la portada |
| 💾 **Persistencia local y nube** | Funciona offline en `localStorage` por mes o sincronizada en Supabase con auto-merge por mes |
| 📊 **Gráfico de distribución y BI** | Tablero BI offline con score de salud financiera, alertas automáticas, hábitos por medio de pago, compromisos a 6 meses y simulador «¿Qué pasa si…?» |
| 🤖 **Asistente de IA (Python + LangChain)** | Diagnóstico ejecutivo mensual, carga de gastos por texto natural y escaneo de tickets/facturas por foto con Gemini `3.5 Flash Lite` |
| 📧 **Avisos por correo** | Recordatorios diarios opcionales de vencimientos pendientes (0, 1 o 3 días antes) aunque la app esté cerrada |

---

## 🛠️ Tecnologías utilizadas

- ⚛️ **React 19 + Vite 7** — UI declarativa con hooks, Context API y PWA instalable (`vite-plugin-pwa`)
- 🎨 **Tailwind CSS v4 + `shell.css`** — Diseño responsive con modo claro/oscuro y tokens propios
- 🎬 **Framer Motion** — Animaciones fluidas y transiciones
- 📧 **Brevo API + Vercel Cron** — Recordatorios diarios opcionales de vencimientos por correo
- 🧠 **Python + LangChain + Pydantic + Gemini (`gemini-3.5-flash-lite`)** — Función serverless en Vercel para diagnóstico BI, parseo de gastos y escaneo de tickets con cuota diaria en Supabase
- 🗓️ **Lucide React** — Íconos limpios y consistentes
- ☁️ **Supabase (Auth + PostgreSQL RLS)** — Espacios personales/familiares, historial de versiones y sincronización optimista
- 📄 **Exportación OOXML (`fflate`) y jsPDF** — Generación local de reportes anuales en `.xlsx` y `.pdf`
- 🧪 **Node Test Runner + PGlite** — Pruebas unitarias de reglas, sincronización y políticas SQL locales
- 💾 **localStorage** — Modo local por mes y borradores aislados por cuenta y espacio

---

## 🖼️ Capturas de pantalla

> *Próximamente.*

```
[ 📊 Tablero ]   [ 📝 Planificación ]   [ 📅 Calendario ]
```

---

## 🚀 Instalación y uso

### Requisitos previos
- Node.js 18 o superior
- npm 9 o superior

### Pasos

```bash
# 1. Clonar el repositorio
git clone https://github.com/tu-usuario/presupuest-app.git

# 2. Entrar al directorio
cd presupuest-app

# 3. Instalar dependencias
npm install

# 4. Iniciar el servidor de desarrollo
npm run dev
```

La aplicación estará disponible en `http://localhost:5173`

---

## 📁 Estructura del proyecto

```
├── src/
│   ├── components/
│   │   ├── account/
│   │   │   ├── AccountBanners.jsx  # Banners de error, invitaciones, migración y conflicto
│   │   │   ├── AuthLoginForm.jsx   # Botón Google OAuth PKCE y acceso por correo
│   │   │   └── FamilyPeople.jsx    # Integrantes e invitaciones de espacios familiares
│   │   ├── Account.jsx             # Cuenta Supabase, selector de espacios y opción de instalación
│   │   ├── Almanac.jsx             # Widget compacto de vencimientos
│   │   ├── Backup.jsx              # Exportación e importación de copias JSON
│   │   ├── BottomNav.jsx           # Barra de navegación inferior móvil
│   │   ├── BudgetPlanner.jsx       # Planificación por categorías e ingresos
│   │   ├── Calendar.jsx            # Calendario, edición y vencimientos recurrentes
│   │   ├── Dashboard.jsx           # Vista principal del tablero (con carga diferida)
│   │   ├── ExpenseTracker.jsx      # Formulario, medios de pago, cuotas y búsqueda/filtros
│   │   ├── Header.jsx              # Cabecera con navegación de meses y herramientas
│   │   ├── InstallPrompt.jsx       # Popup flotante no invasivo de instalación PWA (Horizon)
│   │   ├── Landing.jsx             # Portada pública, acceso y capacidades instalables
│   │   ├── MonthlyTools.jsx        # Otros ingresos, metas, tarjetas y categorías editables
│   │   ├── Reminders.jsx           # Recordatorios configurables en dispositivo y por correo
│   │   └── Reports.jsx             # Informes anuales y comparativas
│   ├── context/
│   │   ├── FeedbackContext.jsx     # Toasts no bloqueantes y ConfirmDialog accesible
│   │   ├── PlannerContext.jsx      # Estado global y persistencia
│   │   ├── PwaInstallContext.jsx   # Detección standalone, beforeinstallprompt y guía de instalación
│   │   └── ThemeContext.jsx        # Modo claro/oscuro
│   ├── utils/
│   │   ├── auth.js                 # Helpers OAuth PKCE, espacios por defecto e invitaciones
│   │   ├── constants.js            # Categorías, tipos de gasto y medios de pago
│   │   ├── exportReports.js        # Exportación local a Excel (.xlsx) y PDF
│   │   ├── formatters.js           # Formateo de moneda y fechas
│   │   ├── planner.js              # Validación, balances, series, edición y respaldos
│   │   ├── pwa.js                  # Detección de instalación PWA, plataforma y cooldown
│   │   ├── reminders.js            # Preferencias, horarios, frecuencias y deduplicación diaria
│   │   ├── reports.js              # Resúmenes anuales y proyección de cierre
│   │   ├── supabase.js             # Cliente y API de Supabase
│   │   ├── sync.js                 # Borradores aislados, auto-merge por clave y ventana de avisos
│   │   └── xlsx.js                 # Generador OOXML (.xlsx) liviano sobre fflate
│   └── shell.css                   # Sistema visual Horizon, responsive, toasts y popups
├── api/                            # Funciones serverless (cron Brevo API y asistente IA Python/LangChain)
├── requirements.txt                # Dependencias mínimas de Python para LangChain + Pydantic + Gemini
├── api_ai_test.py                  # Pruebas pytest de la capa IA (mocks de LangChain y Supabase)
├── analytics.test.js               # Pruebas del motor BI, simulador y helpers de IA
├── supabase/migrations/            # Esquema SQL, triggers, endurecimiento y políticas RLS
├── api.test.js                     # Pruebas del handler serverless de recordatorios por correo
├── planner.test.js                 # Pruebas de reglas, series, informes y exportación
└── cloud.test.js                   # Pruebas de sync/auto-merge, auth, reminders, PWA y SQL (PGlite)
```

---

## 📈 Estado del proyecto

> 🟢 **Activo** — Funcional y en mejora continua.

- [x] Registro y clasificación de gastos
- [x] Planificación presupuestaria por categoría
- [x] Calendario de vencimientos con indicadores visuales
- [x] Conversión de vencimientos a gastos reales
- [x] Persistencia mensual automática
- [x] Diseño responsive
- [x] Exportación a Excel y PDF
- [x] Modo oscuro
- [x] PWA offline y sincronización opcional en Supabase
- [x] Vencimientos recurrentes mensuales y eliminación de series pendientes
- [x] Recordatorios configurables («Cargá tus gastos de hoy» y anticipación de vencimientos)
- [x] Medios de pago, buscador y filtros combinados en movimientos
- [x] Edición y borrado de tarjetas y categorías personalizadas
- [x] Popup y guía de instalación PWA con estética Horizon
- [ ] Soporte multi-moneda

---

## 👩‍💻 Autoría

Desarrollado por **Katherine Gómez**   
📅 2026

---

<div align="center">
  <sub>Hecho con ☕ y muchas ganas de organizar las finanzas.</sub>
</div>

## Registro y respaldo de datos

- Elegí el mes antes de cargar un gasto. La fecha debe estar dentro de ese mes.
- En el calendario, «Registrar pago» abre un borrador. Solo la confirmación crea el gasto y marca el vencimiento como pagado. Eliminar ese gasto vuelve a dejar el vencimiento pendiente.
- Los pagos históricos sin vínculo no se concilian automáticamente. Revisá el historial antes de reabrirlos para evitar duplicados.
- El filtro afecta el detalle. Los totales y las alertas de presupuesto siempre corresponden al mes completo.
- En «Copias de seguridad», descargá un JSON privado antes de cambiar de navegador. La restauración reemplaza los meses y categorías incluidos en el archivo. Conserva el resto. Cerrá otras pestañas antes de restaurar.
- Ejecutá `npm test` para verificar las reglas con almacenamiento simulado.

## Plan y movimientos

- En **Planificación**, cargá el ingreso principal, otras fuentes de ingresos y metas mensuales. Las categorías y los alias de tarjeta se comparten entre meses: podés editarlos o quitar tarjetas y categorías personalizadas en cualquier momento (sin guardar números de tarjeta).
- **Completar presupuestos** toma solo categorías sin asignar del mes anterior. Un cero explícito se respeta. Borrá el importe para volver a dejar el campo sin asignar.
- En **Nuevo gasto**, elegí **Medio de pago** (efectivo, transferencia, QR/billetera virtual, débito, crédito o débito automático) y, si es **Ahorro**, vinculá el aporte a una meta mensual. Quitar la meta conserva los movimientos.
- La lista de movimientos incluye **buscador sin distinción de tildes** y filtros combinados por categoría, tarjeta y persona (en espacios familiares), mostrando conteo y subtotal filtrado.
- En **Calendario**, podés **editar** vencimientos pendientes (servicio, monto, tipo y fecha dentro del mes) o programarlos como **recurrentes mensuales** (de 2 a 60 meses, ajustando automáticamente fin de mes) y usar **Eliminar serie** para quitar los pagos pendientes desde ese mes en adelante.
- Para repetir un gasto o comprar en cuotas, elegí frecuencia mensual o cuotas con tarjeta (2 a 60 meses, incluido el actual). Los centavos sobrantes se reparten entre las primeras cuotas. El primer importe queda registrado en el mes elegido y los siguientes quedan pendientes en el calendario.
- El saldo disponible mensual resta los gastos y aportes de los ingresos cargados. El proyectado también resta vencimientos pendientes. No hay arrastre de saldo ni conexión con el banco.

## Informes

La pestaña **Informes** usa el año del mes activo. Seleccioná una barra para cambiar el mes o elegí otro período en la tabla comparativa. Enero permite comparar con diciembre del año anterior. Los totales suman los meses registrados, incluidos los futuros. Si un mes no se puede leer, aparece identificado y se excluye del cálculo.

- **Gastos** excluye los movimientos de tipo Ahorro. El disponible resta ambos conceptos de los ingresos. La distribución de categorías usa el presupuesto anual como denominador y el uso incluye ahorros.
- **Saldo estimado al cierre** descuenta los pendientes y extrapola el gasto diario variable del mes actual según los días transcurridos, incluido hoy. No extrapola cuotas, series, pagos del calendario ni ahorro. Para otros meses se muestra solo el saldo tras pendientes.
- **Excel y PDF** generan en el dispositivo un resumen anual, el detalle por categoría y los gastos y ahorros registrados. Las descargas contienen datos privados. No reemplazan el respaldo JSON.

## Cuenta y espacios de Supabase

Al abrir la aplicación sin sesión se muestra una portada informativa con el resumen de funcionalidades, cómo se protegen los datos y acceso directo mediante **Continuar con Google** (OAuth 2.0 + PKCE) o correo y contraseña (incluye recuperación de clave y un acceso opcional para probar en modo local). Al ingresar con una cuenta, se abre o crea automáticamente tu espacio **Personal** en Supabase para guardar todos los cambios en tu cuenta (y si tenías datos previos en el navegador, te ofrece copiarlos). Podés cambiar al modo local desde **Cuenta y espacios** en cualquier momento. Abrir o sincronizar un espacio requiere conexión.

- **Migración inicial.** Desde el mismo navegador y origen de tus datos, abrí tu espacio personal vacío y elegí **Copiar mis datos locales a la nube**. El original se conserva y evoluciona por separado. Para migrar desde otra dirección, exportá el JSON desde el sitio anterior y restauralo en el espacio elegido.
- **Familia.** El titular puede crear invitaciones de un solo uso (vencen en 72 h) con enlace compartible o restringidas al **correo de Google** del familiar, revocar invitaciones pendientes o agregar/quitar integrantes manualmente por ID de cuenta. Cada cuenta puede tener un espacio propio de cada tipo y participar en varios espacios compartidos (hasta 12 integrantes adicionales por familia). Todos pueden leer y editar el presupuesto familiar (mostrando quién cargó cada movimiento nuevo). Solo el titular administra integrantes y restaura versiones históricas.
- **Sincronización.** Los cambios se agrupan tras una pausa al editar. La app consulta la revisión cada 30 segundos mientras está visible, al recuperar el foco o la conexión y al pulsar **Sincronizar ahora**. Tras un corte, los cambios pendientes quedan en el navegador bajo una clave por cuenta y espacio (si un borrador se corrompe, se resguarda en cuarentena y se recarga la copia válida de la nube). Cuando dos dispositivos editan meses o claves distintos, `spaceStore` realiza **auto-merge** sin conflicto; si ambos modifican la misma clave o se reemplazó el espacio completo, aparece el estado de conflicto para elegir qué versión conservar.
- **Privacidad.** Los datos locales y borradores pendientes no están cifrados en el navegador. Cerrar sesión no los elimina. Usá un perfil privado en equipos compartidos. Revocar un acceso no borra archivos descargados o copias que ya estén fuera del servidor.
- **Historial.** Cada espacio guarda hasta 20 estados anteriores de los datos en la misma base. La restauración reemplaza el contenido del espacio, sin cambiar integrantes. Mantené también una copia JSON independiente. El límite por espacio es de 4 000 000 bytes de JSON en PostgreSQL.
- **Recordatorios y vencimientos.** Desde la campana podés configurar en el dispositivo el recordatorio **«Cargá tus gastos de hoy»** (hora, frecuencia y días personalizados, con prueba inmediata) y el aviso de vencimientos próximos con ventana de **0, 1, 2, 3, 5 o 7 días** (funcionan con la app abierta, con respaldo toast si no hay permiso de notificación). Si iniciás sesión, también podés activar un resumen diario opcional por correo (0, 1 o 3 días antes) que llega aunque la app esté cerrada.
- **Instalación PWA.** Cuando la app no está instalada, muestra un popup no invasivo con estética Horizon (descartable por 14 días), ofrece **Instalar aplicación** en el menú de cuenta (tanto en modo local como con sesión) y cuenta con una tarjeta y acceso directo en la portada. Si ya está abierta como app instalada (`standalone`), estos avisos se ocultan automáticamente.

### Configuración de infraestructura

La migración de PostgreSQL está en `supabase/migrations`. Ya se aplicó en el proyecto conectado. El cliente incluye la URL pública y la clave publicable y permite sustituir ambas mediante `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` en `.env.local` (podés usar `.env.example` como plantilla). Nunca uses una clave secreta en el frontend.

Antes de publicar el frontend, configurá en Supabase Auth la URL del sitio y las redirecciones autorizadas para el dominio definitivo y los orígenes de desarrollo. El registro solicita volver al origen actual. Verificá la confirmación de correo y el inicio de sesión en el dominio elegido.

Para habilitar **Continuar con Google**:
1. En **Google Cloud Console → APIs y servicios → Credenciales**, creá un **ID de cliente de OAuth 2.0 (Aplicación web)** y agregá como URI de redireccionamiento autorizado `https://<tu-proyecto>.supabase.co/auth/v1/callback` (en el proyecto por defecto actual: `https://oqqfxpgazlqicbnitpwh.supabase.co/auth/v1/callback`).
2. En **Supabase Dashboard → Authentication → Providers → Google**, habilitá el proveedor con ese **Client ID** y **Client Secret** (nunca guardes el Client Secret en el frontend ni en `.env`).
3. En **Supabase Dashboard → Authentication → URL Configuration**, agregá `https://planner-presupuest-app.vercel.app`, `https://planner-presupuest-app.vercel.app/**`, `http://localhost:5173` y `http://localhost:4173` en **Redirect URLs** (con **Site URL** apuntando a `https://planner-presupuest-app.vercel.app` en producción).

`npm test` ejecuta las pruebas de reglas y sincronización con datos simulados y las políticas SQL en PostgreSQL local mediante PGlite. No crea usuarios ni escribe en la base remota.

Para más detalles sobre el diseño del sistema y la lista de verificación previa a producción, consultá [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) y [docs/SECURITY.md](docs/SECURITY.md).
