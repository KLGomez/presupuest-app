import { supabase } from '../../utils/supabase'
import { googleOAuthOptions } from '../../utils/auth'

const button = 'text-indigo-700 dark:text-indigo-300 underline py-2 px-1 font-semibold'
const primary = 'bg-indigo-600 text-white rounded-xl px-4 py-2 font-semibold'

function GoogleIcon() {
    return <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
        <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
        <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
    </svg>
}

export default function AuthLoginForm({ run }) {
    return <>
        <button type="button" className="google-btn" onClick={()=>run(async()=>{
            const {error} = await supabase.auth.signInWithOAuth(googleOAuthOptions(window.location.origin))
            if (error) return 'No se pudo iniciar con Google. Verificá tu conexión o que el acceso con Google esté habilitado.'
            return 'Redirigiendo a Google…'
        })}>
            <GoogleIcon/>
            <span>Continuar con Google</span>
        </button>
        <div className="auth-divider"><span>o con tu correo</span></div>
        <form className="flex flex-wrap gap-2" onSubmit={event=>{
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            const signup = event.nativeEvent.submitter?.value === 'signup'
            const credentials = {email:form.get('email').trim(),password:form.get('password')}
            run(async()=>{
                const {error,data} = signup ? await supabase.auth.signUp({...credentials, options:{emailRedirectTo:window.location.origin}})
                    : await supabase.auth.signInWithPassword(credentials)
                if (error) return 'No se pudo ingresar. Revisá tu correo, contraseña y confirmación de cuenta.'
                return data.session ? '' : 'Revisá tu correo para confirmar el registro y luego iniciá sesión.'
            })
        }}>
            <input required className="planner-input" type="email" name="email" autoComplete="email" placeholder="Correo" aria-label="Correo"/>
            <input required className="planner-input" minLength={8} name="password" type="password" autoComplete="current-password" placeholder="Contraseña (8 o más)" aria-label="Contraseña"/>
            <button className={primary}>Ingresar</button>
            <button className={button} value="signup">Crear cuenta</button>
            <button type="button" className={button} onClick={event=>{
                const email = event.currentTarget.form?.elements.email?.value.trim()
                if (!email) {
                    run(async()=>'Ingresá tu correo arriba para restablecer la contraseña.')
                    return
                }
                run(async()=>{
                    const {error} = await supabase.auth.resetPasswordForEmail(email, {redirectTo:window.location.origin})
                    if (error) return 'No se pudo enviar el correo de recuperación. Intentá más tarde.'
                    return 'Si el correo está registrado, enviamos un enlace para restablecer la contraseña.'
                })
            }}>¿Olvidaste tu contraseña?</button>
        </form>
    </>
}
