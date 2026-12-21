# Seguridad y Privacidad — PresupuestApp (`presupuest-app`)

Este documento detalla los controles de seguridad implementados en la aplicación, las verificaciones obligatorias antes de publicar en producción y las limitaciones de privacidad conocidas.

---

## 1. Controles implementados en el repositorio

### 1.1 Base de datos PostgreSQL y RLS (Supabase)
Definidos en [`supabase/migrations/20261216185348_planner_spaces.sql`](../supabase/migrations/20261216185348_planner_spaces.sql) y endurecidos en [`supabase/migrations/20261218140500_security_hardening.sql`](../supabase/migrations/20261218140500_security_hardening.sql):

- **Privilegios mínimos por columna:** `REVOKE ALL` por defecto; el rol `authenticated` solo posee `SELECT`, `INSERT(kind)` y `UPDATE(payload, members)` sobre `public.planner_spaces`, y `SELECT` sobre `public.planner_versions`. No puede manipular `owner_id` ni `revision` desde el cliente.
- **Row Level Security (RLS):**
  - Lectura y escritura sobre `planner_spaces` restringidas a `owner_id = auth.uid()` o `auth.uid() = ANY(members)`.
  - Acceso al historial `planner_versions` restringido exclusivamente a `owner_id`.
- **Validación estructural de `payload->'entries'` en servidor:** el trigger `planner_internal.save_version()` llama a `planner_internal.valid_payload_entries(new.payload)` para rechazar claves arbitrarias o tipos JSON inválidos (solo admite `planner-cards`, `planner-categories` como arrays y `planner-YYYY-MM` como objetos) y mantiene el tope de `4 000 000` bytes.
- **Integridad de integrantes, invitaciones y abandono voluntario:**
  - El trigger bloquea que un integrante modifique `members`, impide duplicados y prohíbe incluir a `owner_id` dentro de `members`.
  - La tabla `public.planner_invites` ([`supabase/migrations/20261218164500_family_invites.sql`](../supabase/migrations/20261218164500_family_invites.sql)) almacena solo el **hash SHA-256** del token (`token_hash`, oculto por privilegios de columna), vencimiento de 72 h y `invited_email` opcional; las RPCs `create_family_invite`, `accept_family_invite`, `revoke_family_invite` y `decline_family_invite` controlan todo el ciclo de vida.
  - La función RPC `public.leave_family_space(uuid)` (`SECURITY DEFINER`, `search_path = ''`) permite que un familiar invitado abandone el espacio por sí mismo de forma controlada.
  - La función RPC `public.space_member_profiles(uuid)` ([`supabase/migrations/20261218170500_member_profiles.sql`](../supabase/migrations/20261218170500_member_profiles.sql), `SECURITY DEFINER`, `search_path = ''`) devuelve únicamente `id`, `display_name` e `is_owner` para los integrantes de un espacio al que el usuario actual tiene acceso, sin exponer correos electrónicos completos ni otros metadatos de `auth.users`.
  - Las preferencias de avisos por correo (`public.notification_preferences`) y el registro anti-duplicado (`public.maturity_email_logs`) se definen en [`supabase/migrations/20261218181500_email_due_notifications.sql`](../supabase/migrations/20261218181500_email_due_notifications.sql) y se endurecen en [`supabase/migrations/20261221000000_email_due_hardening.sql`](../supabase/migrations/20261221000000_email_due_hardening.sql): RLS con `(select auth.uid())`, columna `last_test_email_at` solo modificable por `service_role`, parseo seguro de fechas (`planner_internal.safe_date`) en `due_maturities_to_notify` y control de frecuencia atómico (`public.claim_test_email_slot`, cooldown de 5 minutos para correos de prueba). `maturity_email_logs` y ambas RPCs permanecen revocados a `anon`/`authenticated`.
- **Protección anti-ráfaga del historial:** `save_version()` conserva hasta 20 copias previas por espacio (`OFFSET 20`) y evita insertar snapshots repetidos en intervalos menores a 30 segundos para impedir el desplazamiento masivo del historial mediante ráfagas de `UPDATE`.

### 1.2 Sesión, sincronización y privacidad en cliente
- **Aislamiento de borradores:** `spaceStore` (`src/utils/sync.js`) aísla cambios no sincronizados bajo `cloud-draft:<userId>:<spaceId>` y valida el tope de `4 MB` (`MAX_PAYLOAD_BYTES`) antes de enviar.
- **Flujo OAuth PKCE y manejo de secretos:** [`src/utils/supabase.js`](../src/utils/supabase.js) fuerza `flowType: 'pkce'` para el inicio de sesión/registro con Google (`signInWithOAuth`). El `Client Secret` de Google OAuth debe cargarse únicamente en el panel de **Supabase Auth → Providers → Google** y nunca en el frontend ni en `.env`. Además, la UI utiliza un ícono SVG inline propio sin cargar avatares externos de terceros para mantener intacta la política `img-src 'self'`.
- **Controles de sesión en [`Account.jsx`](../src/components/Account.jsx):**
  - **Salir de este espacio:** disponible para integrantes en espacios familiares compartidos.
  - **Limpiar borradores en este equipo (`clearAccountDrafts`):** borra `cloud-draft:<uid>:*`, `cloud-draft-corrupt:<uid>:*` (respaldos de cuarentena ante borradores dañados) y `planner_last_space:<uid>` sin afectar los datos locales de otras cuentas ni `planner-YYYY-MM`.
  - **Cerrar en todos los dispositivos (`scope: 'global'`):** revoca las sesiones activas en otros navegadores o dispositivos.
- **Avisos de vencimientos por correo (`api/due-reminders.js`):**
  - El cron diario (`GET /api/due-reminders`) valida `Authorization: Bearer <CRON_SECRET>` usando `crypto.timingSafeEqual`.
  - El correo de prueba (`POST /api/due-reminders` con `{ action: 'test' }`) exige un JWT válido de Supabase, aplica rate limit por usuario (`claim_test_email_slot`, 5 minutos) y envía exclusivamente a `user.email` de la sesión autenticada (nunca acepta un destinatario arbitrario).
  - Las credenciales (`SUPABASE_SERVICE_ROLE_KEY`, `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `CRON_SECRET`, `GEMINI_API_KEY`) deben vivir solo en variables de entorno de servidor en Vercel (nunca con prefijo `VITE_`). Se recomienda validar en Brevo el remitente dedicado de la app (`presupuestapp.avisos@gmail.com` o dominio propio).
- **Asistente de IA (`api/ai_assistant.py` + `20261221120000_ai_quota.sql`):**
  - Exige JWT válido de Supabase (`GET /auth/v1/user`) antes de invocar a Gemini y aplica cuota diaria atómica en servidor (`public.claim_ai_quota`, 20 usos/día por defecto, tabla `public.ai_usage_daily` revocada a roles cliente).
  - Las fotos de tickets se comprimen en cliente, se validan por tipo MIME (`image/jpeg`, `image/png`, `image/webp`) y tamaño máximo, y **no se almacenan** en servidor ni base de datos.
  - Todas las salidas estructuradas de Pydantic se vuelven a sanear contra las categorías, tarjetas y rangos válidos del usuario antes de pre-llenar el formulario (sin guardado automático).

### 1.3 Cabeceras HTTP de seguridad
Configuradas tanto para **Cloudflare Pages / Netlify** ([`public/_headers`](../public/_headers)) como para **Vercel** ([`vercel.json`](../vercel.json)):
- `Content-Security-Policy` restrictiva (`default-src 'self'`, `script-src 'self'`, conexiones limitadas a `'self'`, `https://*.supabase.co` y `wss://*.supabase.co`, `frame-ancestors 'none'`, `object-src 'none'`).
- `X-Frame-Options: DENY` y `X-Content-Type-Options: nosniff`.
- `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` restrictiva y `Strict-Transport-Security`.

---

## 2. Checklist obligatoria antes de publicar en producción

1. **Aplicar las migraciones SQL** en el proyecto remoto de Supabase en orden (`20261218140500_security_hardening.sql`, `20261218164500_family_invites.sql`, `20261218170500_member_profiles.sql`, `20261218181500_email_due_notifications.sql` y `20261221000000_email_due_hardening.sql`):
   ```bash
   npx supabase db push
   ```
   *(O ejecutar [`supabase/migrations/20261218140500_security_hardening.sql`](../supabase/migrations/20261218140500_security_hardening.sql) desde el SQL Editor de Supabase.)*
2. **Restringir URLs en Supabase Auth → URL Configuration:**
   - Configurar **Site URL** con el dominio productivo definitivo (HTTPS).
   - Limitar **Redirect URLs** únicamente a los orígenes exactos de producción y desarrollo local (evitar comodines abiertos `*`).
   - Si habilitás Google OAuth, verificar en Google Cloud Console que el URI de callback sea exclusivamente `https://<tu-proyecto>.supabase.co/auth/v1/callback`.
3. **Protección contra bots y abuso en Supabase Auth:**
   - Habilitar **CAPTCHA** (Cloudflare Turnstile o hCaptcha) en registro, inicio de sesión y recuperación de contraseña.
   - Revisar y ajustar **Rate Limits** de correo electrónico y autenticación.
   - Activar **Leaked Password Protection** (verificación de contraseñas comprometidas).
4. **Verificar cabeceras HTTP en el dominio desplegado:** si usás un hosting distinto a Vercel/Netlify/Cloudflare Pages (por ejemplo, Firebase Hosting o Nginx), trasladar exactamente las cabeceras de [`public/_headers`](../public/_headers) a su archivo de configuración (`firebase.json` o bloque `server`).

---

## 3. Consideraciones y limitaciones conocidas

- **`localStorage` sin cifrar:** tanto los datos en modo local como los borradores pendientes y tokens de sesión de Supabase se almacenan sin cifrado en el navegador. En equipos compartidos, usá un perfil privado de navegador, utilizá **Limpiar borradores en este equipo** y cerrá sesión al finalizar.
- **Sin cifrado extremo a extremo (E2EE):** Supabase cifra los datos en tránsito (TLS) y en disco, pero la columna `payload` es legible para administradores del proyecto Supabase.
- **Exportaciones locales:** los archivos `.json`, `.xlsx` y `.pdf` descargados contienen información financiera privada sin contraseña.
- **Exportación Excel sin `exceljs`:** la antigua dependencia `exceljs@^4.4.0` (que arrastraba alertas transitivas en `unzipper`, `archiver`, `minimatch`, `brace-expansion`, `glob` y `uuid`) fue reemplazada por el generador OOXML minimalista local [`src/utils/xlsx.js`](../src/utils/xlsx.js) sobre `fflate`. Actualmente `npm audit --omit=dev` reporta **0 vulnerabilidades**.
