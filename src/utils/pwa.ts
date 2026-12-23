import type { StorageAdapter } from '../types/planner.ts'

export const INSTALL_DISMISS_KEY = 'presupuestapp_install_dismissed'
export const INSTALL_DISMISS_DAYS = 14
const DAY_MS = 86_400_000

export type InstallPlatform = 'ios' | 'android' | 'desktop'

interface SafariNavigator extends Navigator {
    standalone?: boolean
}

export interface WindowLike {
    matchMedia?: (query: string) => { matches: boolean }
    navigator?: SafariNavigator | { standalone?: boolean }
    document?: { referrer?: string }
}

export interface DismissInstallPromptOptions {
    permanent?: boolean
    now?: number
}

export interface InstallPopupState {
    isInstalled: boolean
    canPrompt: boolean
    platform: InstallPlatform | string
    dismissed: boolean
}

export function isStandaloneApp(
    win: WindowLike | undefined = typeof window !== 'undefined' ? window : undefined,
): boolean {
    if (!win) return false
    try {
        const modes = ['standalone', 'fullscreen', 'minimal-ui']
        if (typeof win.matchMedia === 'function' && modes.some(m => win.matchMedia!(`(display-mode: ${m})`).matches)) {
            return true
        }
        if (win.navigator && 'standalone' in win.navigator && win.navigator.standalone === true) return true
        if (win.document?.referrer?.startsWith('android-app://')) return true
    } catch {
        return false
    }
    return false
}

export function detectInstallPlatform(ua = '', maxTouchPoints = 0): InstallPlatform {
    const text = String(ua || '').toLowerCase()
    if (/iphone|ipad|ipod/.test(text)) return 'ios'
    if (/macintosh/.test(text) && Number(maxTouchPoints) > 1) return 'ios'
    if (/android/.test(text)) return 'android'
    return 'desktop'
}

export function isInstallPromptDismissed(
    storage: Pick<StorageAdapter, 'getItem'> | null | undefined,
    now: number = Date.now(),
): boolean {
    try {
        const raw = storage?.getItem(INSTALL_DISMISS_KEY)
        if (!raw) return false
        if (raw === 'forever') return true
        const ts = Number(raw)
        if (!Number.isFinite(ts) || ts <= 0) return false
        return (now - ts) < INSTALL_DISMISS_DAYS * DAY_MS
    } catch {
        return false
    }
}

export function dismissInstallPrompt(
    storage: Pick<StorageAdapter, 'setItem'> | null | undefined,
    { permanent = false, now = Date.now() }: DismissInstallPromptOptions = {},
): void {
    try {
        storage?.setItem(INSTALL_DISMISS_KEY, permanent ? 'forever' : String(now))
    } catch { /* Almacenamiento opcional */ }
}

export function shouldShowInstallPopup({
    isInstalled,
    canPrompt,
    platform,
    dismissed,
}: InstallPopupState): boolean {
    if (isInstalled || dismissed) return false
    return Boolean(canPrompt || platform === 'ios')
}
