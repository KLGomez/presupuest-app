export function googleOAuthOptions(origin) {
    return {
        provider: 'google',
        options: {
            redirectTo: origin,
            queryParams: { prompt: 'select_account' },
        },
    }
}

export function readOAuthCallbackError(search = '', hash = '') {
    const query = new URLSearchParams(search)
    const fragment = new URLSearchParams(hash.replace(/^#/, ''))
    const code = query.get('error') || fragment.get('error')
    const description = query.get('error_description') || fragment.get('error_description')
    if (!code && !description) return ''
    if (code === 'access_denied') return 'Se canceló el inicio de sesión con Google.'
    return 'No se pudo completar el ingreso con Google. Intentá nuevamente o usá correo y contraseña.'
}

export function authProviderLabel(user) {
    const provider = user?.app_metadata?.provider
    const providers = user?.app_metadata?.providers
    if (provider === 'google') return 'Google'
    if (Array.isArray(providers) && providers.includes('google') && !providers.includes('email')) {
        return 'Google'
    }
    return 'Correo'
}

export function displayAccountName(user) {
    return user?.user_metadata?.full_name || user?.user_metadata?.name || user?.email || ''
}
