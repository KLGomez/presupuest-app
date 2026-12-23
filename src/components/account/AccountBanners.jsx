import { api } from '../../utils/supabase'
import { backup } from '../../utils/planner'

const button = 'text-indigo-700 dark:text-indigo-300 underline py-2 px-1 font-semibold'
const primary = 'bg-indigo-600 text-white rounded-xl px-4 py-2 font-semibold'

export default function AccountBanners({
    authError,
    onDismissAuthError,
    inviteError,
    onDismissInviteError,
    user,
    pendingInviteToken,
    busy,
    onAcceptInvite,
    onDiscardPendingInvite,
    visibleIncoming,
    run,
    onDeclineInvite,
    showMigrationBanner,
    db,
    onDismissMigration,
    status,
    confirm,
}) {
    return <>
        {authError && <div role="alert" className="max-w-7xl mx-auto p-3 flex items-center justify-between gap-2">
            <span>{authError}</span>
            <button type="button" className={button} onClick={onDismissAuthError}>Cerrar</button>
        </div>}
        {inviteError && <div role="alert" className="max-w-7xl mx-auto p-3 flex items-center justify-between gap-2 bg-red-50 dark:bg-red-950/40 border-b border-red-200 dark:border-red-800 text-sm">
            <span>{inviteError}</span>
            <button type="button" className={button} onClick={onDismissInviteError}>Cerrar</button>
        </div>}
        {user && pendingInviteToken && <div role="status" className="max-w-7xl mx-auto p-3 flex flex-wrap items-center justify-between gap-2 bg-emerald-50 dark:bg-emerald-950/50 border-b border-emerald-200 dark:border-emerald-800 text-sm">
            <span>Tenés una invitación pendiente para sumarte a un espacio familiar.</span>
            <div className="flex items-center gap-3">
                <button type="button" disabled={busy} className={primary} onClick={()=>onAcceptInvite({token:pendingInviteToken})}>Aceptar y abrir espacio</button>
                <button type="button" disabled={busy} className={button} onClick={onDiscardPendingInvite}>Descartar</button>
            </div>
        </div>}
        {visibleIncoming.map(inv => <div key={inv.id} role="status" className="max-w-7xl mx-auto p-3 flex flex-wrap items-center justify-between gap-2 bg-emerald-50 dark:bg-emerald-950/50 border-b border-emerald-200 dark:border-emerald-800 text-sm">
            <span>Te invitaron al espacio familiar <strong>{inv.space_label}</strong>.</span>
            <div className="flex items-center gap-3">
                <button type="button" disabled={busy} className={primary} onClick={()=>onAcceptInvite({id:inv.id})}>Unirme</button>
                <button type="button" disabled={busy} className={button} onClick={()=>run(async()=>{
                    await api.declineInvite(inv.id)
                    onDeclineInvite(inv.id)
                    return 'Invitación rechazada.'
                })}>Rechazar</button>
            </div>
        </div>)}
        {showMigrationBanner && <div role="status" className="max-w-7xl mx-auto p-3 flex flex-wrap items-center justify-between gap-2 bg-emerald-50 dark:bg-emerald-950/50 border-b border-emerald-200 dark:border-emerald-800 text-sm">
            <span>Tenés registros guardados en este navegador. ¿Querés copiarlos a tu cuenta personal?</span>
            <div className="flex items-center gap-3">
                <button type="button" className={primary} onClick={()=>run(async()=>{
                    db.replace(backup(localStorage))
                    onDismissMigration()
                    return 'Datos locales copiados a tu cuenta.'
                })}>Copiar a mi cuenta</button>
                <button type="button" className={button} onClick={onDismissMigration}>Ahora no</button>
            </div>
        </div>}
        {db && status==='Conflicto' && <div role="alert" className="max-w-7xl mx-auto p-3">
            Hay cambios en otro dispositivo. Descargá una copia antes de elegir qué versión conservar.
            {Array.isArray(db.conflicts) && db.conflicts.length > 0 && (
                <ul className="mt-1.5 text-xs space-y-0.5 list-disc pl-5">
                    {db.conflicts.map((c, idx) => (
                        <li key={`${c.key}-${idx}`}>
                            <strong>{c.label}:</strong> {c.reason}
                        </li>
                    ))}
                </ul>
            )}
            {['remote','local'].map(choice=><button key={choice} className={button} onClick={async()=>{
                const ok = await confirm({
                    title: 'Resolver conflicto',
                    message: 'Se reemplazará la otra versión completa. ¿Continuar?',
                    confirmLabel: choice === 'remote' ? 'Usar la nube' : 'Conservar borrador',
                    tone: 'danger',
                })
                if (ok) db.sync(api,choice)
            }}>{choice==='remote'?'Usar la nube':'Conservar este borrador'}</button>)}
        </div>}
    </>
}
