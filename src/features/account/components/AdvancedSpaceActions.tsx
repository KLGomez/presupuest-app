import { ChevronDown } from 'lucide-react'
import type { SpaceSummary, SpaceVersionSummary } from '../../../types/cloud.ts'
import type { SpaceStorageAdapter } from '../../../types/planner.ts'
import { backup } from '../../../utils/planner.ts'
import { api, supabase } from '../../../utils/supabase.ts'

export interface ConfirmDialogOptions {
    title?: string
    message?: string
    confirmLabel?: string
    cancelLabel?: string
    tone?: 'default' | 'danger'
}

export interface AdvancedSpaceActionsProps {
    row: SpaceSummary | undefined
    uid: string
    db: SpaceStorageAdapter | undefined
    versions: SpaceVersionSummary[]
    setVersions: (versions: SpaceVersionSummary[]) => void
    canOfferLocalCopy: boolean
    run: (task: () => Promise<string | void>) => void | Promise<void>
    confirm: (options?: ConfirmDialogOptions) => Promise<boolean>
    reload: () => Promise<void>
    onSwitchToLocal: () => void | Promise<void>
    onClearDrafts: () => void | Promise<void>
}

export function AdvancedSpaceActions({
    row,
    uid,
    db,
    versions,
    setVersions,
    canOfferLocalCopy,
    run,
    confirm,
    reload,
    onSwitchToLocal,
    onClearDrafts,
}: AdvancedSpaceActionsProps) {
    return (
        <details className="account-advanced">
            <summary>
                <span>Opciones avanzadas</span>
                <ChevronDown />
            </summary>
            <div className="account-advanced-body">
                {row?.owner_id === uid && db && (
                    <button
                        type="button"
                        className="account-advanced-item"
                        onClick={() => run(async () => {
                            const history = await api.versions(row.id)
                            setVersions(history)
                            if (!history.length) return 'Todavía no hay copias automáticas.'
                        })}
                    >
                        Ver copias automáticas
                    </button>
                )}
                {!!versions.length && (
                    <div className="account-versions">
                        {versions.map((v) => (
                            <button
                                type="button"
                                className="account-link-btn"
                                key={v.revision}
                                onClick={() => run(async () => {
                                    if (!row || !db) return
                                    const copy = await api.version(row.id, v.revision)
                                    if (db.dirty) return 'Sincronizá los cambios antes de restaurar.'
                                    const ok = await confirm({
                                        title: 'Restaurar versión',
                                        message: '¿Reemplazar todo el espacio con esta versión?',
                                        confirmLabel: 'Restaurar',
                                        tone: 'danger',
                                    })
                                    if (ok) db.replace(copy)
                                })}
                            >
                                Restaurar versión {v.revision} · {new Date(v.saved_at).toLocaleString('es-AR')}
                            </button>
                        ))}
                    </div>
                )}
                {canOfferLocalCopy && (
                    <button
                        type="button"
                        className="account-advanced-item"
                        onClick={() => run(async () => {
                            if (!db) return
                            const copy = backup(localStorage)
                            if (!Object.keys(copy.entries).length) return 'No hay registros locales.'
                            const ok = await confirm({
                                title: 'Copiar datos locales',
                                message: '¿Copiar todos los meses, categorías y tarjetas locales a tu espacio personal? El original quedará en este navegador.',
                                confirmLabel: 'Copiar a la nube',
                            })
                            if (ok) db.replace(copy)
                        })}
                    >
                        Copiar datos locales a la nube
                    </button>
                )}
                {db && (
                    <button
                        type="button"
                        className="account-advanced-item"
                        onClick={() => db.sync(api)}
                    >
                        Sincronizar ahora
                    </button>
                )}
                <button
                    type="button"
                    className="account-advanced-item"
                    onClick={() => run(reload)}
                >
                    Actualizar espacios
                </button>
                {db && (
                    <button
                        type="button"
                        className="account-advanced-item"
                        onClick={async () => {
                            if (db.dirty) {
                                const ok = await confirm({
                                    title: 'Volver a datos locales',
                                    message: 'Los cambios pendientes se enviarán al volver a abrir el espacio. ¿Continuar?',
                                    confirmLabel: 'Continuar',
                                })
                                if (!ok) return
                            }
                            await onSwitchToLocal()
                        }}
                    >
                        Volver a datos locales
                    </button>
                )}
                <button
                    type="button"
                    className="account-advanced-item"
                    onClick={() => run(async () => {
                        const ok = await confirm({
                            title: 'Limpiar borradores',
                            message: db?.dirty
                                ? 'Hay cambios pendientes. Se perderán si limpiás los borradores locales. ¿Continuar?'
                                : '¿Eliminar los borradores y preferencias de nube de tu cuenta en este navegador?',
                            confirmLabel: 'Limpiar',
                            tone: 'danger',
                        })
                        if (!ok) return
                        await onClearDrafts()
                        return 'Se eliminaron los borradores de tu cuenta en este navegador.'
                    })}
                >
                    Limpiar borradores en este equipo
                </button>
                <button
                    type="button"
                    className="account-advanced-item"
                    onClick={() => run(async () => {
                        const ok = await confirm({
                            title: 'Cerrar todas las sesiones',
                            message: 'Se cerrará la sesión en este navegador y se revocarán tus sesiones activas en otros dispositivos. ¿Continuar?',
                            confirmLabel: 'Cerrar en todos',
                            tone: 'danger',
                        })
                        if (!ok) return
                        const { error } = await supabase.auth.signOut({ scope: 'global' })
                        if (error) throw error
                    })}
                >
                    Cerrar en todos los dispositivos
                </button>
            </div>
        </details>
    )
}
