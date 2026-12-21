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
| 💸 **Registro de gastos** | Registrá gastos con monto, categoría, tipo y fecha |
| 🗂️ **Clasificación por categorías** | Organizá por Vivienda, Alimentación, Transporte, y más |
| 📅 **Calendario de vencimientos** | Visualizá vencimientos en un calendario mensual interactivo |
| 🔄 **Conversión de vencimientos** | Convertí un vencimiento directamente en un gasto registrado |
| 💾 **Persistencia local** | En modo local los datos se guardan en `localStorage` por mes |
| 📊 **Gráfico de distribución** | Visualizá la distribución de gastos con un gráfico de dona en colores pastel |
| 📧 **Avisos por correo** | Recordatorios diarios opcionales de vencimientos pendientes (0, 1 o 3 días antes) |

---

## 🛠️ Tecnologías utilizadas

- ⚛️ **React 19 + Vite 7** — UI declarativa con hooks, Context API y PWA instalable (`vite-plugin-pwa`)
- 🎨 **Tailwind CSS v4 + `shell.css`** — Diseño responsive con modo claro/oscuro y tokens propios
- 🎬 **Framer Motion** — Animaciones fluidas y transiciones
- 📧 **Gmail SMTP (`nodemailer`) + Vercel Cron** — Recordatorios diarios opcionales de vencimientos por correo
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
│   │   ├── Account.jsx       # Cuenta Supabase y selector de espacios
│   │   ├── Almanac.jsx       # Widget compacto de vencimientos
│   │   ├── Backup.jsx        # Exportación e importación de copias JSON
│   │   ├── BottomNav.jsx     # Barra de navegación inferior móvil
│   │   ├── BudgetPlanner.jsx # Planificación por categorías e ingresos
│   │   ├── Calendar.jsx      # Calendario de vencimientos
│   │   ├── Dashboard.jsx     # Vista principal del tablero
│   │   ├── ExpenseTracker.jsx# Formulario y lista de gastos/cuotas
│   │   ├── Header.jsx        # Cabecera con navegación de meses y herramientas
│   │   ├── MonthlyTools.jsx  # Otros ingresos, metas, tarjetas y categorías
│   │   ├── Reminders.jsx     # Avisos de vencimientos próximos
│   │   ├── Reports.jsx       # Informes anuales y comparativas
│   │   └── ui/
│   │       └── NoteCard.jsx  # Contenedor visual de tarjetas
│   ├── context/
│   │   ├── PlannerContext.jsx# Estado global y persistencia
│   │   └── ThemeContext.jsx  # Modo claro/oscuro
│   ├── utils/
│   │   ├── constants.js      # Categorías y tipos de gasto
│   │   ├── exportReports.js  # Exportación local a Excel y PDF
│   │   ├── formatters.js     # Formateo de moneda y fechas
│   │   ├── planner.js        # Validación, balances, series y respaldos
│   │   ├── reports.js        # Resúmenes anuales y proyección de cierre
│   │   ├── supabase.js       # Cliente y API de Supabase
│   │   └── sync.js           # Almacén de borradores, conflictos y avisos
│   └── shell.css             # Sistema visual Horizon y responsive
├── api/                      # Funciones serverless (cron y correo de prueba Gmail SMTP)
├── supabase/migrations/      # Esquema SQL, triggers y políticas RLS
├── planner.test.js           # Pruebas de reglas, informes y exportación
└── cloud.test.js             # Pruebas de sincronización y políticas SQL (PGlite)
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

- En **Plan**, cargá el ingreso principal, otras fuentes de ingresos y metas mensuales. Las categorías y los alias de tarjeta se comparten entre meses. No guardes números de tarjeta.
- **Completar presupuestos** toma solo categorías sin asignar del mes anterior. Un cero explícito se respeta. Borrá el importe para volver a dejar el campo sin asignar.
- En **Nuevo gasto**, elegí **Ahorro** como tipo para vincular el aporte a una meta mensual. Quitar la meta conserva los movimientos.
- Para repetir un gasto, ingresá el monto mensual. Para cuotas, elegí una tarjeta e ingresá el precio total financiado. El plazo es de 2 a 60 meses, incluido el actual. Los centavos sobrantes se reparten entre las primeras cuotas.
- El primer importe queda registrado en el mes elegido. Los siguientes aparecen pendientes en el calendario del mismo día o del último día disponible. Confirmá cada pago al realizarlo. La edición y la eliminación afectan únicamente al movimiento seleccionado.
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
- **Sincronización.** Los cambios se agrupan tras una pausa al editar. La app consulta la revisión cada 30 segundos mientras está visible, al recuperar el foco o la conexión y al pulsar **Sincronizar ahora**. Tras un corte, los cambios pendientes quedan en el navegador bajo una clave por cuenta y espacio. Esperá la indicación de sincronización antes de cerrar. En caso de conflicto, descargá el JSON del borrador antes de elegir la versión completa que querés conservar. No se fusionan movimientos automáticamente.
- **Privacidad.** Los datos locales y borradores pendientes no están cifrados en el navegador. Cerrar sesión no los elimina. Usá un perfil privado en equipos compartidos. Revocar un acceso no borra archivos descargados o copias que ya estén fuera del servidor.
- **Historial.** Cada espacio guarda hasta 20 estados anteriores de los datos en la misma base. La restauración reemplaza el contenido del espacio, sin cambiar integrantes. Mantené también una copia JSON independiente. El límite por espacio es de 4 000 000 bytes de JSON en PostgreSQL.
- **Vencimientos.** El aviso diario opcional del navegador funciona con la app abierta y consulta el espacio visible desde hoy hasta tres días después. Si iniciás sesión, también podés activar un resumen diario opcional por correo (0, 1 o 3 días antes) desde la campana de avisos. No hay notificaciones push en segundo plano.

### Configuración de infraestructura

La migración de PostgreSQL está en `supabase/migrations`. Ya se aplicó en el proyecto conectado. El cliente incluye la URL pública y la clave publicable y permite sustituir ambas mediante `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` en `.env.local` (podés usar `.env.example` como plantilla). Nunca uses una clave secreta en el frontend.

Antes de publicar el frontend, configurá en Supabase Auth la URL del sitio y las redirecciones autorizadas para el dominio definitivo y los orígenes de desarrollo. El registro solicita volver al origen actual. Verificá la confirmación de correo y el inicio de sesión en el dominio elegido.

Para habilitar **Continuar con Google**:
1. En **Google Cloud Console → APIs y servicios → Credenciales**, creá un **ID de cliente de OAuth 2.0 (Aplicación web)** y agregá como URI de redireccionamiento autorizado `https://<tu-proyecto>.supabase.co/auth/v1/callback` (en el proyecto por defecto actual: `https://oqqfxpgazlqicbnitpwh.supabase.co/auth/v1/callback`).
2. En **Supabase Dashboard → Authentication → Providers → Google**, habilitá el proveedor con ese **Client ID** y **Client Secret** (nunca guardes el Client Secret en el frontend ni en `.env`).
3. En **Supabase Dashboard → Authentication → URL Configuration**, agregá `https://planner-presupuest-app.vercel.app`, `https://planner-presupuest-app.vercel.app/**`, `http://localhost:5173` y `http://localhost:4173` en **Redirect URLs** (con **Site URL** apuntando a `https://planner-presupuest-app.vercel.app` en producción).

`npm test` ejecuta las pruebas de reglas y sincronización con datos simulados y las políticas SQL en PostgreSQL local mediante PGlite. No crea usuarios ni escribe en la base remota.

Para más detalles sobre el diseño del sistema y la lista de verificación previa a producción, consultá [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) y [docs/SECURITY.md](docs/SECURITY.md).
