const button = 'text-indigo-700 dark:text-indigo-300 underline py-2 px-1 font-semibold'
const primary = 'bg-indigo-600 text-white rounded-xl px-4 py-2 font-semibold'

export function AuthLoadingScreen() {
    return (
        <div className="shell min-h-dvh grid place-items-center p-6">
            <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                Cargando PresupuestApp…
            </p>
        </div>
    )
}

export interface SpaceBootstrapScreenProps {
    spaceError: string
    onRetry: () => void
    onUseLocal: () => void
    onSignOut: () => void
}

export function SpaceBootstrapScreen({
    spaceError,
    onRetry,
    onUseLocal,
    onSignOut,
}: SpaceBootstrapScreenProps) {
    return (
        <div className="shell min-h-dvh grid place-items-center p-6">
            <div className="panel max-w-md w-full space-y-4 text-center">
                <h2 className="text-xl font-bold">
                    {spaceError ? 'No pudimos abrir tu espacio' : 'Preparando tu espacio personal en la nube…'}
                </h2>
                <p className="text-sm opacity-80">
                    {spaceError || 'Conectando tus meses y presupuestos a tu cuenta.'}
                </p>
                {spaceError && (
                    <div className="flex flex-wrap justify-center gap-2">
                        <button type="button" className={primary} onClick={onRetry}>
                            Reintentar
                        </button>
                        <button type="button" className={button} onClick={onUseLocal}>
                            Usar modo local temporalmente
                        </button>
                        <button type="button" className={button} onClick={onSignOut}>
                            Cerrar sesión
                        </button>
                    </div>
                )}
            </div>
        </div>
    )
}
