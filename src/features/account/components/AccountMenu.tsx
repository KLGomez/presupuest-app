import { Download, LogOut, UserRound } from 'lucide-react'
import type { FormEvent, MouseEvent } from 'react'
import AuthLoginForm from '../../../components/account/AuthLoginForm'
import FamilyPeople from '../../../components/account/FamilyPeople'
import type {
    FamilyInvite,
    SpaceKind,
    SpaceSummary,
    SpaceVersionSummary,
    SupabaseUserLike,
} from '../../../types/cloud.ts'
import type { SpaceStorageAdapter, SyncStatusCode } from '../../../types/planner.ts'
import {
    friendlyUserName,
    hasLocalPlannerData,
    spaceDisplayLabel,
    userInitials,
} from '../../../utils/auth.ts'
import { api, supabase } from '../../../utils/supabase.ts'
import {
    AdvancedSpaceActions,
    type ConfirmDialogOptions,
} from './AdvancedSpaceActions.tsx'
import { SpaceSwitcher } from './SpaceSwitcher.tsx'

const button = 'text-indigo-700 dark:text-indigo-300 underline py-2 px-1 font-semibold'
const primary = 'bg-indigo-600 text-white rounded-xl px-4 py-2 font-semibold'

export interface AccountMenuProps {
    user: SupabaseUserLike | null
    spaces: SpaceSummary[]
    row: SpaceSummary | undefined
    db: SpaceStorageAdapter | undefined
    status: string
    statusCode: SyncStatusCode | 'connecting'
    busy: boolean
    message: string
    recovering: boolean
    guestLocal: boolean
    isInstalled: boolean
    versions: SpaceVersionSummary[]
    setVersions: (versions: SpaceVersionSummary[]) => void
    visibleIncoming: FamilyInvite[]
    run: (task: () => Promise<string | void>) => void | Promise<void>
    reload: () => Promise<void>
    confirm: (options?: ConfirmDialogOptions) => Promise<boolean>
    onOpenSpace: (space: SpaceSummary | SpaceKind) => void
    onAcceptInvite: (payload: { id?: string; token?: string }) => void | Promise<void>
    onDeclineInvite: (id: string) => void
    onLeaveSpace: () => void | Promise<void>
    onOpenInstallModal: () => void
    onBackToLanding: () => void
    onPasswordRecovered: () => void
    onSwitchToLocal: () => void | Promise<void>
    onClearDrafts: () => void | Promise<void>
}

export function AccountMenu({
    user,
    spaces,
    row,
    db,
    status,
    statusCode,
    busy,
    message,
    recovering,
    guestLocal,
    isInstalled,
    versions,
    setVersions,
    visibleIncoming,
    run,
    reload,
    confirm,
    onOpenSpace,
    onAcceptInvite,
    onDeclineInvite,
    onLeaveSpace,
    onOpenInstallModal,
    onBackToLanding,
    onPasswordRecovered,
    onSwitchToLocal,
    onClearDrafts,
}: AccountMenuProps) {
    const uid = user?.id ?? ''
    const badge = db ? (row?.kind === 'family' ? 'Familia' : 'Personal') : (user ? 'Local' : '')
    const currentName = friendlyUserName(user)
    const initials = userInitials(user)
    const activeSpaceLabel = db ? spaceDisplayLabel(row, uid, spaces) : 'Datos locales'
    const isSynced = statusCode === 'synced'
    const needsSync = Boolean(db && (statusCode === 'pending' || statusCode === 'error'))
    const ownsFamily = spaces.some((s) => s.owner_id === uid && s.kind === 'family')
    const ownsPersonal = spaces.some((s) => s.owner_id === uid && s.kind === 'personal')
    const canOfferLocalCopy = Boolean(
        db && row?.kind === 'personal' && row.owner_id === uid
        && !Object.keys(db.payload.entries).length && hasLocalPlannerData(localStorage),
    )

    function handleInstallClick(event: MouseEvent<HTMLButtonElement>) {
        const menu = event.currentTarget.closest('details')
        if (menu) menu.open = false
        onOpenInstallModal()
    }

    function handlePasswordSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const rawPassword = new FormData(event.currentTarget).get('newPassword')
        const password = typeof rawPassword === 'string' ? rawPassword : ''
        run(async () => {
            const { error } = await supabase.auth.updateUser({ password })
            if (error) return 'No se pudo actualizar la contraseña.'
            onPasswordRecovered()
            return 'Contraseña actualizada.'
        })
    }

    return (
        <details className="tool-menu account">
            <summary aria-label="Mi cuenta" title={status || 'Mi cuenta'}>
                <UserRound />
                {badge && <span className="account-badge">{badge}</span>}
                {db && <i className={isSynced ? 'ok' : ''} />}
            </summary>
            <div className={user ? 'tool-body account-popover' : 'tool-body'}>
                {!user ? (
                    <>
                        <h3>Ingresar a la nube</h3>
                        <p className="text-xs opacity-80 mt-1">Los datos actuales están en este dispositivo.</p>
                        <fieldset disabled={busy} className="space-y-2 py-3 min-w-0">
                            <AuthLoginForm run={run} />
                            {!isInstalled && (
                                <button
                                    type="button"
                                    className="account-install-btn mt-2"
                                    onClick={handleInstallClick}
                                >
                                    <Download size={15} aria-hidden="true" />
                                    <span>Instalar aplicación</span>
                                </button>
                            )}
                            {guestLocal && (
                                <button
                                    type="button"
                                    className={button + ' block mt-2'}
                                    onClick={onBackToLanding}
                                >
                                    Volver a la portada
                                </button>
                            )}
                        </fieldset>
                        <p role="status" className="account-status-msg">{busy ? 'Procesando…' : message}</p>
                    </>
                ) : (
                    <fieldset disabled={busy} className="min-w-0">
                        <div className="account-profile">
                            <div className="account-avatar" aria-hidden="true">{initials}</div>
                            <div className="account-profile-info">
                                <span className="account-profile-name">{currentName}</span>
                                <span className="account-profile-meta">
                                    {db && (
                                        <span
                                            className={isSynced ? 'account-status-dot ok' : 'account-status-dot'}
                                            aria-hidden="true"
                                        />
                                    )}
                                    <span>{db ? `${activeSpaceLabel} · ${status || 'Conectando…'}` : 'Datos locales'}</span>
                                    {needsSync && (
                                        <button
                                            type="button"
                                            className="account-link-btn"
                                            onClick={() => db?.sync(api)}
                                        >
                                            Sincronizar
                                        </button>
                                    )}
                                </span>
                            </div>
                        </div>
                        {recovering && (
                            <form
                                className="flex flex-wrap gap-2 py-3 border-b border-[var(--line)]"
                                onSubmit={handlePasswordSubmit}
                            >
                                <input
                                    required
                                    className="planner-input grow"
                                    minLength={8}
                                    name="newPassword"
                                    type="password"
                                    autoComplete="new-password"
                                    placeholder="Nueva contraseña (8 o más)"
                                    aria-label="Nueva contraseña"
                                />
                                <button className={primary}>Guardar clave</button>
                            </form>
                        )}
                        <SpaceSwitcher
                            spaces={spaces}
                            row={row}
                            uid={uid}
                            ownsPersonal={ownsPersonal}
                            ownsFamily={ownsFamily}
                            onOpenSpace={onOpenSpace}
                        />
                        {row?.kind === 'family' && db && (
                            <FamilyPeople
                                key={row.id}
                                row={row}
                                uid={uid}
                                currentName={currentName}
                                db={db}
                                run={run}
                                reload={reload}
                                confirm={confirm}
                                onLeave={onLeaveSpace}
                            />
                        )}
                        {!!visibleIncoming.length && (
                            <div className="account-section">
                                <p className="account-section-title">
                                    Invitaciones recibidas ({visibleIncoming.length})
                                </p>
                                <ul className="account-people-list">
                                    {visibleIncoming.map((inv) => (
                                        <li key={inv.id} className="account-person">
                                            <span className="account-person-name">{inv.space_label}</span>
                                            <div className="flex items-center gap-2 shrink-0">
                                                <button
                                                    type="button"
                                                    className="account-link-btn"
                                                    onClick={() => onAcceptInvite({ id: inv.id })}
                                                >
                                                    Unirme
                                                </button>
                                                <button
                                                    type="button"
                                                    className="account-danger-btn"
                                                    onClick={() => run(async () => {
                                                        await api.declineInvite(inv.id)
                                                        onDeclineInvite(inv.id)
                                                        return 'Invitación rechazada.'
                                                    })}
                                                >
                                                    Rechazar
                                                </button>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}
                        {!isInstalled && (
                            <div className="account-section">
                                <p className="account-section-title">Aplicación</p>
                                <button
                                    type="button"
                                    className="account-install-btn"
                                    onClick={handleInstallClick}
                                >
                                    <Download size={15} aria-hidden="true" />
                                    <span>Instalar aplicación</span>
                                </button>
                            </div>
                        )}
                        <AdvancedSpaceActions
                            row={row}
                            uid={uid}
                            db={db}
                            versions={versions}
                            setVersions={setVersions}
                            canOfferLocalCopy={canOfferLocalCopy}
                            run={run}
                            confirm={confirm}
                            reload={reload}
                            onSwitchToLocal={onSwitchToLocal}
                            onClearDrafts={onClearDrafts}
                        />
                        <div className="account-footer">
                            <button
                                type="button"
                                className="account-signout"
                                onClick={() => run(async () => {
                                    if (db?.dirty) {
                                        const ok = await confirm({
                                            title: 'Cerrar sesión',
                                            message: 'Hay cambios pendientes. El borrador quedará en este dispositivo. ¿Cerrar sesión?',
                                            confirmLabel: 'Cerrar sesión',
                                            tone: 'danger',
                                        })
                                        if (!ok) return
                                    }
                                    const { error } = await supabase.auth.signOut({ scope: 'local' })
                                    if (error) throw error
                                })}
                            >
                                <LogOut size={15} />
                                <span>Cerrar sesión</span>
                            </button>
                        </div>
                        <p role="status" className="account-status-msg">{busy ? 'Procesando…' : message}</p>
                    </fieldset>
                )}
            </div>
        </details>
    )
}
