import { Download, Wallet, X } from 'lucide-react'
import { AnimatePresence, m } from 'framer-motion'
import { usePwaInstall } from '../context/PwaInstallContext'

export default function InstallPrompt() {
    const { isInstalled, popupVisible, platform, canPrompt, dismissPopup, triggerInstall } = usePwaInstall()

    return (
        <AnimatePresence>
            {!isInstalled && popupVisible && (
                <m.aside
                    key="install-popup"
                    initial={{ opacity: 0, y: 18, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 14, scale: 0.97 }}
                    transition={{ type: 'spring', stiffness: 320, damping: 28 }}
                    className="install-popup"
                    role="region"
                    aria-label="Instalar PresupuestApp"
                >
                    <div className="install-popup-banner">
                        <div className="install-popup-brand">
                            <span className="install-popup-badge" aria-hidden="true">
                                <Wallet size={17} />
                            </span>
                            <div className="min-w-0">
                                <span className="install-popup-eyebrow">App instalable</span>
                                <p className="install-popup-title">Instalá PresupuestApp</p>
                            </div>
                        </div>
                        <button
                            type="button"
                            className="install-popup-close"
                            onClick={() => dismissPopup()}
                            aria-label="Cerrar sugerencia de instalación"
                        >
                            <X size={16} aria-hidden="true" />
                        </button>
                    </div>
                    <div className="install-popup-body">
                        <p className="install-popup-desc">
                            Abrila directo desde tu inicio y usala incluso sin conexión.
                        </p>
                        <div className="install-popup-actions">
                            <button
                                type="button"
                                className="install-popup-btn-secondary"
                                onClick={() => dismissPopup()}
                            >
                                Ahora no
                            </button>
                            <button
                                type="button"
                                className="install-popup-btn-primary"
                                onClick={triggerInstall}
                            >
                                <Download size={15} aria-hidden="true" />
                                <span>{canPrompt ? 'Instalar app' : platform === 'ios' ? 'Ver cómo instalar' : 'Instalar app'}</span>
                            </button>
                        </div>
                    </div>
                </m.aside>
            )}
        </AnimatePresence>
    )
}
