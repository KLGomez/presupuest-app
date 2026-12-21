import {
  BellRing,
  CalendarClock,
  CheckCircle2,
  DatabaseBackup,
  Download,
  FileSpreadsheet,
  KeyRound,
  Lock,
  Moon,
  ShieldCheck,
  Smartphone,
  Sun,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { usePwaInstall } from '../context/PwaInstallContext';

const FEATURES = [
  {
    icon: TrendingUp,
    title: 'Presupuesto y saldo proyectado',
    description: 'Controlá lo disponible real del mes y lo que queda después de cubrir tus vencimientos.',
  },
  {
    icon: CalendarClock,
    title: 'Calendario de vencimientos y cuotas',
    description: 'Programá vencimientos recurrentes mensuales, alertas de próximos pagos y seguí compras financiadas de 2 a 60 cuotas.',
  },
  {
    icon: BellRing,
    title: 'Recordatorios a tu medida',
    description: 'Configurá avisos para cargar tus gastos en el horario y frecuencia que elijas, y alertas anticipadas de vencimientos por dispositivo o correo.',
  },
  {
    icon: FileSpreadsheet,
    title: 'Informes anuales y exportación',
    description: 'Compará evolución mes a mes, revisá la proyección de cierre y descargá en Excel o PDF.',
  },
  {
    icon: Users,
    title: 'Espacio personal y familiar',
    description: 'Mantené tu presupuesto individual e invitá personas por enlace o correo de Google a un espacio compartido.',
  },
  {
    icon: Download,
    title: 'Descargable en tu dispositivo',
    description: 'Instalá PresupuestApp como aplicación en tu celular o computadora para abrirla en un toque y usarla incluso sin conexión.',
    isInstall: true,
  },
];

const SECURITY_BLOCKS = [
  {
    icon: ShieldCheck,
    title: 'Solo guardamos lo necesario:',
    body: (
      <>
        únicamente tus movimientos, presupuestos, categorías y correo de acceso.{' '}
        <strong>No pedimos conexión bancaria ni números de tarjeta.</strong>
      </>
    ),
  },
  {
    icon: Lock,
    title: 'Aislamiento por cuenta (RLS):',
    body: 'cada cliente tiene su propio espacio protegido en PostgreSQL; solo tu cuenta (o las personas que invites expresamente a un espacio familiar) puede leer o editar tus datos.',
  },
  {
    icon: KeyRound,
    title: 'Acceso seguro y conexión cifrada:',
    body: (
      <>
        podés entrar con <strong>Google OAuth (PKCE)</strong> o correo y contraseña; todo viaja cifrado por HTTPS/TLS con cabeceras de seguridad CSP.
      </>
    ),
  },
  {
    icon: DatabaseBackup,
    title: 'Vos mantenés el control:',
    body: 'podés descargar copias en JSON, Excel o PDF cuando quieras, restaurar hasta 20 versiones automáticas o cerrar sesión en todos tus dispositivos.',
  },
];

export default function Landing({ authForm, busy, message, authError, hasPendingInvite = false, onDismissError, onTryLocal }) {
  const { isDark, toggleTheme } = useTheme();
  const { isInstalled, openInstallModal } = usePwaInstall();
  const year = new Date().getFullYear();

  return (
    <div className="shell landing">
      <header className="mast landing-nav">
        <div className="wrap landing-nav-inner">
          <div className="brand">
            <span>
              <Wallet size={20} aria-hidden="true" />
            </span>
            PresupuestApp
          </div>

          <div className="landing-nav-actions">
            <nav aria-label="Secciones de la página" className="landing-links">
              <a href="#funciones">Qué hace</a>
              <a href="#seguridad">Seguridad</a>
            </nav>

            <button
              type="button"
              className="landing-theme-btn"
              onClick={toggleTheme}
              aria-label={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
              title={isDark ? 'Modo claro' : 'Modo oscuro'}
            >
              {isDark ? <Sun size={19} aria-hidden="true" /> : <Moon size={19} aria-hidden="true" />}
            </button>
          </div>
        </div>
      </header>

      <main className="wrap landing-main">
        <section className="landing-hero" aria-labelledby="landing-hero-title">
          <div className="landing-copy">
            <span className="landing-badge">Finanzas personales y familiares</span>
            <h1 id="landing-hero-title">
              Organizá tus gastos mensuales en un solo lugar, siempre en tu cuenta
            </h1>
            <p className="landing-subtitle">
              Registrá ingresos, presupuestos, cuotas y vencimientos. Al ingresar, tus datos se guardan automáticamente en tu espacio personal en la nube.
            </p>
            <ul className="landing-pills" aria-label="Garantías principales">
              <li>
                <CheckCircle2 size={15} aria-hidden="true" />
                <span>Google o correo</span>
              </li>
              <li>
                <ShieldCheck size={15} aria-hidden="true" />
                <span>Datos aislados por cuenta</span>
              </li>
              <li>
                <Smartphone size={15} aria-hidden="true" />
                <span>PWA instalable</span>
              </li>
            </ul>
          </div>

          <aside className="panel landing-auth-card" aria-labelledby="landing-auth-title">
            <div className="landing-auth-head">
              <h2 id="landing-auth-title">Ingresá o creá tu cuenta</h2>
              <p>Accedé gratis para guardar y sincronizar tus meses entre dispositivos.</p>
            </div>

            <div className="landing-auth-body">
              {hasPendingInvite && (
                <div role="status" className="landing-invite-callout">
                  Te invitaron a sumarte a un espacio familiar. Ingresá con Google o con tu correo para aceptar la invitación.
                </div>
              )}
              {authError && (
                <div role="alert" className="landing-alert">
                  <span>{authError}</span>
                  <button type="button" onClick={onDismissError}>
                    Cerrar
                  </button>
                </div>
              )}

              <fieldset disabled={busy} className="space-y-2 min-w-0">
                {authForm}
              </fieldset>

              <p role="status" className="landing-status">
                {busy ? 'Procesando…' : message}
              </p>

              <div className="landing-local-wrap">
                <button type="button" className="landing-local-btn" onClick={onTryLocal}>
                  ¿Querés mirar primero? Probar en modo local (sin cuenta)
                </button>
              </div>
            </div>
          </aside>
        </section>

        <section id="funciones" className="landing-section" aria-labelledby="funciones-title">
          <h2 id="funciones-title">Todo lo esencial, sin vueltas</h2>
          <div className="landing-grid">
            {FEATURES.map((item) => {
              const Icon = item.icon;
              return (
                <article key={item.title} className="panel landing-card">
                  <div className="landing-card-icon">
                    <Icon size={20} aria-hidden="true" />
                  </div>
                  <div>
                    <h3>{item.title}</h3>
                    <p>{item.description}</p>
                    {item.isInstall && (
                      isInstalled ? (
                        <span className="landing-install-status">
                          <CheckCircle2 size={14} aria-hidden="true" />
                          <span>Ya instalada en este dispositivo</span>
                        </span>
                      ) : (
                        <button type="button" className="landing-install-link" onClick={openInstallModal}>
                          <Download size={14} aria-hidden="true" />
                          <span>Instalar en este dispositivo</span>
                        </button>
                      )
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <section id="seguridad" className="landing-section" aria-labelledby="seguridad-title">
          <h2 id="seguridad-title">Cómo cuidamos tus datos</h2>
          <div className="landing-security-grid">
            {SECURITY_BLOCKS.map((block) => {
              const Icon = block.icon;
              return (
                <article key={block.title} className="panel landing-security-item">
                  <div className="landing-security-icon">
                    <Icon size={18} aria-hidden="true" />
                  </div>
                  <p>
                    <strong>{block.title}</strong> {block.body}
                  </p>
                </article>
              );
            })}
          </div>
        </section>
      </main>

      <footer className="wrap landing-footer">
        <p>PresupuestApp · {year}</p>
        <p>
          En equipos compartidos cerrá sesión al terminar. Podés exportar copias en JSON, Excel o PDF en cualquier momento.
        </p>
      </footer>
    </div>
  );
}
