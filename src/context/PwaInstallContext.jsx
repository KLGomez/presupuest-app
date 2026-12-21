import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Share, SquarePlus, Wallet, X } from 'lucide-react'
import { useFeedback } from './FeedbackContext'
import {
    detectInstallPlatform,
    dismissInstallPrompt,
    isInstallPromptDismissed,
    isStandaloneApp,
    shouldShowInstallPopup,
} from '../utils/pwa'

const PwaInstallContext = createContext(null)

export function PwaInstallProvider({ children }) {
    const { toast } = useFeedback()
    const [isInstalled, setIsInstalled] = useState(() => isStandaloneApp())
    const [platform] = useState(() => (
        typeof navigator !== 'undefined'
            ? detectInstallPlatform(navigator.userAgent, navigator.maxTouchPoints)
            : 'desktop'
    ))
    const [deferredPrompt, setDeferredPrompt] = useState(null)
    const [dismissed, setDismissed] = useState(() => (
        typeof window !== 'undefined' ? isInstallPromptDismissed(localStorage) : false
    ))
    const [popupReady, setPopupReady] = useState(false)
    const [guideOpen, setGuideOpen] = useState(false)
    const closeBtnRef = useRef(null)
    const prevFocusRef = useRef(null)

    useEffect(() => {
        const timer = setTimeout(() => setPopupReady(true), 2500)
        return () => clearTimeout(timer)
    }, [])

    useEffect(() => {
        if (typeof window === 'undefined') return undefined
        const onBeforeInstall = (event) => {
            event.preventDefault()
            setDeferredPrompt(event)
        }
        const onAppInstalled = () => {
            setIsInstalled(true)
            setDeferredPrompt(null)
            setGuideOpen(false)
            dismissInstallPrompt(localStorage, { permanent: true })
            setDismissed(true)
            toast('PresupuestApp se instaló en tu dispositivo.', { tone: 'success' })
        }
        window.addEventListener('beforeinstallprompt', onBeforeInstall)
        window.addEventListener('appinstalled', onAppInstalled)

        const mq = typeof window.matchMedia === 'function'
            ? window.matchMedia('(display-mode: standalone)')
            : null
        const onDisplayChange = (event) => {
            if (event.matches) {
                setIsInstalled(true)
                setDeferredPrompt(null)
                setGuideOpen(false)
            }
        }
        mq?.addEventListener?.('change', onDisplayChange)

        return () => {
            window.removeEventListener('beforeinstallprompt', onBeforeInstall)
            window.removeEventListener('appinstalled', onAppInstalled)
            mq?.removeEventListener?.('change', onDisplayChange)
        }
    }, [toast])

    useEffect(() => {
        if (!guideOpen) return undefined
        prevFocusRef.current = document.activeElement
        const prevOverflow = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        closeBtnRef.current?.focus()
        const onKeyDown = (event) => {
            if (event.key === 'Escape') {
                event.preventDefault()
                setGuideOpen(false)
            }
        }
        document.addEventListener('keydown', onKeyDown)
        return () => {
            document.body.style.overflow = prevOverflow
            document.removeEventListener('keydown', onKeyDown)
            const prev = prevFocusRef.current
            prevFocusRef.current = null
            if (prev && typeof prev.focus === 'function' && prev.isConnected) prev.focus()
        }
    }, [guideOpen])

    const dismissPopup = useCallback(({ permanent = false } = {}) => {
        dismissInstallPrompt(localStorage, { permanent })
        setDismissed(true)
    }, [])

    const openGuide = useCallback(() => {
        setGuideOpen(true)
    }, [])

    const closeGuide = useCallback(() => {
        setGuideOpen(false)
    }, [])

    const triggerInstall = useCallback(async () => {
        if (isInstalled) return
        if (deferredPrompt) {
            const promptEvent = deferredPrompt
            setDeferredPrompt(null)
            try {
                await promptEvent.prompt()
                const choice = await promptEvent.userChoice
                if (choice?.outcome === 'accepted') {
                    setIsInstalled(true)
                    dismissInstallPrompt(localStorage, { permanent: true })
                    setDismissed(true)
                    toast('¡Listo! PresupuestApp se está instalando.', { tone: 'success' })
                }
            } catch {
                setGuideOpen(true)
            }
            return
        }
        setGuideOpen(true)
    }, [deferredPrompt, isInstalled, toast])

    const canPrompt = Boolean(deferredPrompt)
    const popupVisible = popupReady && shouldShowInstallPopup({
        isInstalled,
        canPrompt,
        platform,
        dismissed,
    })

    const value = useMemo(() => ({
        isInstalled,
        canPrompt,
        platform,
        popupVisible,
        dismissPopup,
        triggerInstall,
        guideOpen,
        openGuide,
        closeGuide,
    }), [isInstalled, canPrompt, platform, popupVisible, dismissPopup, triggerInstall, guideOpen, openGuide, closeGuide])

    return (
        <PwaInstallContext.Provider value={value}>
            {children}
            {guideOpen && (
                <div
                    className="confirm-backdrop"
                    onMouseDown={(event) => {
                        if (event.target === event.currentTarget) closeGuide()
                    }}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="install-guide-title"
                        className="confirm-dialog install-guide-dialog"
                    >
                        <div className="install-popup-banner install-guide-banner">
                            <div className="install-popup-brand">
                                <span className="install-popup-badge" aria-hidden="true">
                                    <Wallet size={18} />
                                </span>
                                <div className="min-w-0">
                                    <h2 id="install-guide-title" className="install-guide-title">Instalá PresupuestApp</h2>
                                    <p className="install-popup-eyebrow">Seguí estos pasos en tu dispositivo</p>
                                </div>
                            </div>
                            <button
                                ref={closeBtnRef}
                                type="button"
                                className="install-popup-close"
                                onClick={closeGuide}
                                aria-label="Cerrar instrucciones"
                            >
                                <X size={18} aria-hidden="true" />
                            </button>
                        </div>
                        <div className="install-guide-body">
                            {platform === 'ios' ? (
                                <ol className="install-guide-steps">
                                    <li>
                                        <span>Tocá el botón <strong>Compartir</strong> <Share size={15} className="inline align-text-bottom" aria-hidden="true" /> en la barra de Safari.</span>
                                    </li>
                                    <li>
                                        <span>Elegí <strong>«Agregar a pantalla de inicio»</strong> <SquarePlus size={15} className="inline align-text-bottom" aria-hidden="true" />.</span>
                                    </li>
                                    <li>
                                        <span>Confirmá con <strong>«Agregar»</strong> para abrirla como aplicación.</span>
                                    </li>
                                </ol>
                            ) : platform === 'android' ? (
                                <ol className="install-guide-steps">
                                    <li><span>Abrí el menú del navegador (los tres puntos <strong>⋮</strong> arriba a la derecha).</span></li>
                                    <li><span>Elegí <strong>«Instalar aplicación»</strong> o <strong>«Agregar a la pantalla principal»</strong>.</span></li>
                                    <li><span>Confirmá para tener acceso directo desde tu inicio.</span></li>
                                </ol>
                            ) : (
                                <ol className="install-guide-steps">
                                    <li><span>En Chrome o Edge, buscá el ícono de <strong>instalar</strong> al final de la barra de direcciones.</span></li>
                                    <li><span>También podés abrir el menú del navegador y elegir <strong>«Instalar PresupuestApp»</strong>.</span></li>
                                    <li><span>La app se abrirá en su propia ventana y funcionará incluso sin conexión.</span></li>
                                </ol>
                            )}
                            <div className="confirm-actions">
                                <button type="button" className="confirm-btn-confirm" onClick={closeGuide}>
                                    Entendido
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </PwaInstallContext.Provider>
    )
}

// eslint-disable-next-line react-refresh/only-export-components
export function usePwaInstall() {
    const context = useContext(PwaInstallContext)
    if (!context) {
        throw new Error('usePwaInstall debe ser usado dentro de un PwaInstallProvider')
    }
    return context
}
