import type {
    DefaultSpaceResolution,
    SpaceSummary,
    SupabaseUserLike,
} from '../types/cloud.ts'
import type { StorageAdapter } from '../types/planner.ts'

export function googleOAuthOptions(origin: string) {
    return {
        provider: 'google' as const,
        options: {
            redirectTo: origin,
            queryParams: { prompt: 'select_account' },
        },
    }
}

export function readOAuthCallbackError(search = '', hash = ''): string {
    const query = new URLSearchParams(search)
    const fragment = new URLSearchParams(hash.replace(/^#/, ''))
    const code = query.get('error') || fragment.get('error')
    const description = query.get('error_description') || fragment.get('error_description')
    if (!code && !description) return ''
    if (code === 'access_denied') return 'Se canceló el inicio de sesión con Google.'
    return 'No se pudo completar el ingreso con Google. Intentá nuevamente o usá correo y contraseña.'
}

export function authProviderLabel(user?: SupabaseUserLike | null): 'Google' | 'Correo' {
    const provider = user?.app_metadata?.provider
    const providers = user?.app_metadata?.providers
    if (provider === 'google') return 'Google'
    if (Array.isArray(providers) && providers.includes('google') && !providers.includes('email')) {
        return 'Google'
    }
    return 'Correo'
}

export function displayAccountName(user?: SupabaseUserLike | null): string {
    return user?.user_metadata?.full_name || user?.user_metadata?.name || user?.email || ''
}

export function friendlyUserName(user?: SupabaseUserLike | null): string {
    const metaName = (user?.user_metadata?.full_name || user?.user_metadata?.name || '').trim()
    if (metaName) return metaName
    const email = (user?.email || '').trim()
    if (email) {
        const prefix = email.includes('@') ? email.split('@')[0] : email
        const words = prefix.split(/[._-]+/).filter(Boolean)
        if (words.length) {
            return words.map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
        }
    }
    return 'Mi cuenta'
}

export function userInitials(user?: SupabaseUserLike | null): string {
    const name = friendlyUserName(user)
    const parts = name.split(/\s+/).filter(Boolean)
    if (!parts.length) return 'P'
    if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase()
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

type SpaceLabelTarget = Pick<SpaceSummary, 'id' | 'kind' | 'owner_id'>

export function spaceDisplayLabel(
    space: SpaceLabelTarget | null | undefined,
    uid: string | null | undefined,
    allSpaces: ReadonlyArray<SpaceLabelTarget> = [],
): string {
    if (!space) return 'Nube'
    if (space.kind === 'personal') return 'Personal'
    if (space.owner_id === uid) return 'Espacio familiar'
    const shared = Array.isArray(allSpaces)
        ? allSpaces.filter(s => s.kind === 'family' && s.owner_id !== uid)
        : []
    if (shared.length > 1) {
        const idx = shared.findIndex(s => s.id === space.id)
        if (idx >= 0) return 'Familia compartida ' + (idx + 1)
    }
    return 'Familia compartida'
}

export function resolveDefaultSpace(
    spaces: ReadonlyArray<SpaceLabelTarget> | null | undefined,
    uid: string | null | undefined,
    savedId?: string | null,
): DefaultSpaceResolution {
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

export function hasLocalPlannerData(
    storage: Pick<StorageAdapter, 'length' | 'key'> | null | undefined,
): boolean {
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

export const PENDING_INVITE_KEY = 'presupuestapp_pending_invite'
const inviteTokenPattern = /^[a-f0-9]{32,128}$/i

export function readInviteTokenFromUrl(search = ''): string {
    const token = new URLSearchParams(search).get('invite')?.trim() || ''
    return inviteTokenPattern.test(token) ? token : ''
}

export function buildInviteUrl(origin: string, token: string): string {
    return `${origin}/?invite=${encodeURIComponent(token)}`
}

export function shortAuthorName(user?: SupabaseUserLike | null): string {
    const fullName = user?.user_metadata?.full_name || user?.user_metadata?.name || ''
    const first = fullName.trim().split(/\s+/)[0]
    if (first) return first.slice(0, 24)
    const email = user?.email || ''
    const prefix = email.includes('@') ? email.split('@')[0] : email
    return prefix.trim().slice(0, 24)
}

export function readPendingInvite(
    storage: Pick<StorageAdapter, 'getItem'> | null | undefined,
): string {
    try {
        const value = storage?.getItem(PENDING_INVITE_KEY) || ''
        return inviteTokenPattern.test(value) ? value : ''
    } catch {
        return ''
    }
}

export function savePendingInvite(
    storage: Pick<StorageAdapter, 'setItem'> | null | undefined,
    token?: string | null,
): void {
    try {
        if (token && inviteTokenPattern.test(token)) {
            storage?.setItem(PENDING_INVITE_KEY, token)
        }
    } catch { /* Almacenamiento opcional */ }
}

export function clearPendingInvite(
    storage: Pick<StorageAdapter, 'removeItem'> | null | undefined,
): void {
    try {
        storage?.removeItem(PENDING_INVITE_KEY)
    } catch { /* Almacenamiento opcional */ }
}
