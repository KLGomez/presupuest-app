import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, Info, TriangleAlert, X } from 'lucide-react'

const FeedbackContext = createContext(null)

const TOAST_ICONS = {
    info: Info,
    success: CheckCircle2,
    error: TriangleAlert,
}

export function FeedbackProvider({ children }) {
    const [toasts, setToasts] = useState([])
    const [dialog, setDialog] = useState(null)
    const nextToastId = useRef(1)
    const timersRef = useRef(new Map())
    const resolverRef = useRef(null)
    const previousFocusRef = useRef(null)
    const cancelBtnRef = useRef(null)
    const confirmBtnRef = useRef(null)

    const dismissToast = useCallback((id) => {
        const timer = timersRef.current.get(id)
        if (timer) {
            clearTimeout(timer)
            timersRef.current.delete(id)
        }
        setToasts((list) => list.filter((item) => item.id !== id))
    }, [])

    const toast = useCallback((message, { tone = 'info', duration = 4200 } = {}) => {
        if (!message) return
        const id = nextToastId.current++
        setToasts((list) => [...list.slice(-3), { id, message, tone }])
        if (duration > 0) {
            const timer = setTimeout(() => dismissToast(id), duration)
            timersRef.current.set(id, timer)
        }
        return id
    }, [dismissToast])

    const closeDialog = useCallback((accepted) => {
        const resolve = resolverRef.current
        resolverRef.current = null
        setDialog(null)
        if (resolve) resolve(Boolean(accepted))
    }, [])

    const confirm = useCallback(({
        title = 'Confirmar acción',
        message = '',
        confirmLabel = 'Confirmar',
        cancelLabel = 'Cancelar',
        tone = 'default',
    } = {}) => {
        if (resolverRef.current) {
            resolverRef.current(false)
            resolverRef.current = null
        }
        if (typeof document !== 'undefined') {
            previousFocusRef.current = document.activeElement
        }
        return new Promise((resolve) => {
            resolverRef.current = resolve
            setDialog({ title, message, confirmLabel, cancelLabel, tone })
        })
    }, [])

    useEffect(() => {
        const timers = timersRef.current
        return () => {
            for (const timer of timers.values()) clearTimeout(timer)
            timers.clear()
            if (resolverRef.current) {
                resolverRef.current(false)
                resolverRef.current = null
            }
        }
    }, [])

    useEffect(() => {
        if (!dialog) return undefined
        const previousOverflow = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        const target = dialog.tone === 'danger' ? cancelBtnRef.current : confirmBtnRef.current
        target?.focus()

        const onKeyDown = (event) => {
            if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                closeDialog(false)
                return
            }
            if (event.key === 'Tab') {
                const buttons = [cancelBtnRef.current, confirmBtnRef.current].filter(Boolean)
                if (buttons.length < 2) return
                const first = buttons[0]
                const last = buttons[buttons.length - 1]
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault()
                    last.focus()
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault()
                    first.focus()
                }
            }
        }

        document.addEventListener('keydown', onKeyDown, true)
        return () => {
            document.body.style.overflow = previousOverflow
            document.removeEventListener('keydown', onKeyDown, true)
            const prev = previousFocusRef.current
            previousFocusRef.current = null
            if (prev && typeof prev.focus === 'function' && prev.isConnected) {
                prev.focus()
            }
        }
    }, [dialog, closeDialog])

    const value = useMemo(() => ({ toast, confirm, dismissToast }), [toast, confirm, dismissToast])

    return (
        <FeedbackContext.Provider value={value}>
            {children}
            {!!toasts.length && (
                <div className="toast-stack" aria-live="polite" aria-relevant="additions text">
                    {toasts.map((item) => {
                        const Icon = TOAST_ICONS[item.tone] || Info
                        return (
                            <div
                                key={item.id}
                                role={item.tone === 'error' ? 'alert' : 'status'}
                                className={`toast-item toast-${item.tone}`}
                            >
                                <Icon size={18} className="toast-icon" aria-hidden="true" />
                                <span className="toast-msg">{item.message}</span>
                                <button
                                    type="button"
                                    className="toast-close"
                                    onClick={() => dismissToast(item.id)}
                                    aria-label="Cerrar aviso"
                                >
                                    <X size={16} aria-hidden="true" />
                                </button>
                            </div>
                        )
                    })}
                </div>
            )}
            {dialog && (
                <div
                    className="confirm-backdrop"
                    onMouseDown={(event) => {
                        if (event.target === event.currentTarget) closeDialog(false)
                    }}
                >
                    <div
                        role="alertdialog"
                        aria-modal="true"
                        aria-labelledby="confirm-dialog-title"
                        aria-describedby="confirm-dialog-desc"
                        className="confirm-dialog"
                    >
                        <h2 id="confirm-dialog-title">{dialog.title}</h2>
                        <p id="confirm-dialog-desc">{dialog.message}</p>
                        <div className="confirm-actions">
                            <button
                                ref={cancelBtnRef}
                                type="button"
                                className="confirm-btn-cancel"
                                onClick={() => closeDialog(false)}
                            >
                                {dialog.cancelLabel}
                            </button>
                            <button
                                ref={confirmBtnRef}
                                type="button"
                                className={dialog.tone === 'danger' ? 'confirm-btn-danger' : 'confirm-btn-confirm'}
                                onClick={() => closeDialog(true)}
                            >
                                {dialog.confirmLabel}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </FeedbackContext.Provider>
    )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useFeedback() {
    const context = useContext(FeedbackContext)
    if (!context) {
        throw new Error('useFeedback debe ser usado dentro de un FeedbackProvider')
    }
    return context
}
