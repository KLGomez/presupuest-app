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

export function resolveDefaultSpace(spaces, uid, savedId) {
    const list = Array.isArray(spaces) ? spaces : []
    if (savedId && list.some(s => s.id === savedId)) {
        return { action: 'open', id: savedId }
    }
    const personal = list.find(s => s.owner_id === uid && s.kind === 'personal')
    if (personal) {
        return { action: 'open', id: personal.id }
    }
    return { action: 'create', kind: 'personal' }
}

const localPlannerKeyPattern = /^planner-\d{4}-(0[1-9]|1[0-2])$/

export function hasLocalPlannerData(storage) {
    if (!storage) return false
    try {
        for (let i = 0; i < storage.length; i++) {
            const key = storage.key(i)
            if (key && (localPlannerKeyPattern.test(key) || key === 'planner-categories' || key === 'planner-cards')) {
                return true
            }
        }
    } catch {
        return false
    }
    return false
}
