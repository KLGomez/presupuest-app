# 📒 Planner de Gastos Mensuales

> Organizá tus finanzas personales con estilo — un tablero visual e intuitivo para el control mensual de gastos.

---

## 📌 ¿Qué es esta aplicación?

**Planner de Gastos Mensuales** reúne el saldo disponible, los vencimientos y el presupuesto por categoría en un resumen adaptable a escritorio y celular. Tocá una fecha para agregar un vencimiento, el ícono del ojo para ocultar el saldo o el mes para cambiar de período.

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
| 🔇 **Control de sonido** | Efectos de sonido sutiles con opción de silenciar |

---

## 🛠️ Tecnologías utilizadas

- ⚛️ **React 19** — UI declarativa con hooks y Context API
- 🎨 **Tailwind CSS v4** — Estilos utilitarios sin CSS customizado
- 🎬 **Framer Motion** — Animaciones fluidas y transiciones
- 🔊 **Web Audio API** — Efectos de sonido generados en el navegador
- 🗓️ **Lucide React** — Íconos limpios y consistentes
- 💾 **localStorage** — Modo local por mes y borradores de sincronización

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
src/
├── components/
│   ├── Calendar.jsx        # Calendario de vencimientos
│   ├── Dashboard.jsx       # Vista principal del tablero
│   ├── BudgetPlanner.jsx   # Planificación por categorías
│   ├── ExpenseTracker.jsx  # Formulario y lista de gastos
│   ├── Almanac.jsx         # Widget compacto de vencimientos
│   ├── Header.jsx          # Cabecera con navegación de meses
│   └── ui/
│       └── NoteCard.jsx    # Tarjeta estilo cuaderno
├── context/
│   ├── PlannerContext.jsx  # Estado global y persistencia
│   └── SoundContext.jsx    # Control de audio
└── utils/
    ├── constants.js        # Categorías y tipos de gasto
    └── formatters.js       # Formateo de moneda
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
- [ ] Exportación a CSV/PDF
- [ ] Soporte multi-moneda
- [ ] Modo oscuro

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

La aplicación abre los datos del dispositivo por defecto. El registro por correo y contraseña está en **Ingresar a la nube**, dentro del ícono de perfil de la esquina superior derecha. Confirmá el correo si se solicita, ingresá y creá un espacio personal o familiar. Después de recargar elegí de nuevo el espacio desde **Cuenta y espacios**. Abrir un espacio requiere conexión.

- **Migración inicial.** Desde el mismo navegador y origen de tus datos, abrí tu espacio personal vacío y elegí **Copiar mis datos locales a la nube**. El original se conserva y evoluciona por separado. Para migrar desde otra dirección, exportá el JSON desde el sitio anterior y restauralo en el espacio elegido.
- **Familia.** El titular agrega o quita integrantes por ID de cuenta. Confirmá el ID con la persona antes de otorgar acceso. Cada cuenta puede tener un espacio propio de cada tipo y participar en varios espacios compartidos. Se admiten hasta 12 integrantes adicionales por familia. Todos pueden leer y editar el presupuesto familiar. Solo el titular administra integrantes y restaura versiones históricas.
- **Sincronización.** Los cambios se agrupan tras una pausa al editar. La app consulta la revisión cada 30 segundos mientras está visible, al recuperar el foco o la conexión y al pulsar **Sincronizar ahora**. Tras un corte, los cambios pendientes quedan en el navegador bajo una clave por cuenta y espacio. Esperá la indicación de sincronización antes de cerrar. En caso de conflicto, descargá el JSON del borrador antes de elegir la versión completa que querés conservar. No se fusionan movimientos automáticamente.
- **Privacidad.** Los datos locales y borradores pendientes no están cifrados en el navegador. Cerrar sesión no los elimina. Usá un perfil privado en equipos compartidos. Revocar un acceso no borra archivos descargados o copias que ya estén fuera del servidor.
- **Historial.** Cada espacio guarda hasta 20 estados anteriores de los datos en la misma base. La restauración reemplaza el contenido del espacio, sin cambiar integrantes. Mantené también una copia JSON independiente. El límite por espacio es de 4 000 000 bytes de JSON en PostgreSQL.
- **Vencimientos.** El aviso diario opcional funciona con la app abierta y permiso del navegador. Consulta el espacio visible desde hoy hasta tres días después. No hay envíos de correo ni notificaciones push en segundo plano.

### Configuración de infraestructura

La migración de PostgreSQL está en `supabase/migrations`. Ya se aplicó en el proyecto conectado. El cliente incluye la URL pública y la clave publicable y permite sustituir ambas mediante `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` en `.env.local`. Nunca uses una clave secreta en el frontend.

Antes de publicar el frontend, configurá en Supabase Auth la URL del sitio y las redirecciones autorizadas para el dominio definitivo y los orígenes de desarrollo. El registro solicita volver al origen actual. Verificá la confirmación de correo y el inicio de sesión en el dominio elegido.

`npm test` ejecuta las pruebas de reglas y sincronización con datos simulados y las políticas SQL en PostgreSQL local mediante PGlite. No crea usuarios ni escribe en la base remota.
