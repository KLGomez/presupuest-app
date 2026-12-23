import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useFeedback } from '../context/FeedbackContext'
import { usePwaInstall } from '../context/PwaInstallContext'
import { AccountMenu } from '../features/account/components/AccountMenu.tsx'
import { AuthLoadingScreen, SpaceBootstrapScreen } from '../features/account/components/AccountScreens.tsx'
import type { ConfirmDialogOptions } from '../features/account/components/AdvancedSpaceActions.tsx'
import { useAuthSession } from '../features/account/hooks/useAuthSession.ts'
import { useCloudSpaces } from '../features/account/hooks/useCloudSpaces.ts'
import { useFamilyInvites } from '../features/account/hooks/useFamilyInvites.ts'
import { useSpaceSync } from '../features/account/hooks/useSpaceSync.ts'
import type { AcceptInvitePayload } from '../features/account/types.ts'
import type { SpaceStorageAdapter } from '../types/planner.ts'
import { hasLocalPlannerData, shortAuthorName } from '../utils/auth.ts'
import { supabase } from '../utils/supabase.ts'
import AccountBanners from './account/AccountBanners'
import AuthLoginForm from './account/AuthLoginForm'
import Landing from './Landing'

const GENERIC_ERROR_MESSAGE =
    'No se pudo completar la operación. Revisá la conexión, los permisos y el almacenamiento.'

interface FeedbackContextValue {
    confirm: (options?: ConfirmDialogOptions) => Promise<boolean>
}

interface PwaInstallContextValue {
    isInstalled: boolean
    openInstallModal: () => void
}

export interface AccountProps {
    children: (
        storage: SpaceStorageAdapter | Storage,
        storageKey: number | string,
        accountMenu: ReactNode,
        author: string,
        uid: string | null,
    ) => ReactNode
}

function extractErrorMessage(err: unknown): string {
    if (err instanceof Error) return err.message
    if (typeof err === 'object' && err !== null && 'message' in err) {
        const msg = (err as { message?: unknown }).message
        return typeof msg === 'string' ? msg : ''
    }
    return ''
}

export default function Account({ children }: AccountProps) {
    const { confirm } = useFeedback() as FeedbackContextValue
    const { isInstalled, openInstallModal } = usePwaInstall() as PwaInstallContextValue
    const [busy, setBusy] = useState(false)

    const signedInRef = useRef<() => void>(() => {})
    const signedOutRef = useRef<() => void>(() => {})
    const markConnectingRef = useRef<() => void>(() => {})
    const reloadInvitesRef = useRef<() => Promise<void>>(async () => {})

    const handleSignedIn = useCallback(() => signedInRef.current(), [])
    const handleSignedOut = useCallback(() => signedOutRef.current(), [])
    const handleConnecting = useCallback(() => markConnectingRef.current(), [])
    const handleAfterReload = useCallback(async () => { await reloadInvitesRef.current() }, [])

    const auth = useAuthSession({ onSignedIn: handleSignedIn, onSignedOut: handleSignedOut })
    const [message, setMessage] = useState<string>(() => auth.initialAuthError)
    const uid = auth.user?.id

    const cloud = useCloudSpaces({
        uid,
        onConnecting: handleConnecting,
        onMessage: setMessage,
        onAfterReload: handleAfterReload,
    })
    const sync = useSpaceSync({ db: cloud.db, uid, spaceId: cloud.current?.id, onNoAccess: cloud.handleNoAccess })
    const invites = useFamilyInvites({
        uid,
        spaces: cloud.spaces,
        retryTick: cloud.retryTick,
        setBusy,
        onMessage: setMessage,
        onSpaceAccepted: cloud.activateAcceptedSpace,
    })

    const { resetOnSignedIn, resetOnSignedOut } = cloud
    const { markConnecting } = sync
    const { reloadIncomingInvites, resetInvites, acceptFamilyInvite } = invites

    useEffect(() => {
        markConnectingRef.current = markConnecting
        reloadInvitesRef.current = reloadIncomingInvites
        signedInRef.current = resetOnSignedIn
        signedOutRef.current = () => {
            resetOnSignedOut()
            resetInvites()
        }
    }, [markConnecting, reloadIncomingInvites, resetOnSignedIn, resetOnSignedOut, resetInvites])

    const run = useCallback(async (task: () => Promise<string | void>): Promise<void> => {
        setBusy(true)
        setMessage('')
        try {
            setMessage((await task()) || '')
        } catch (err) {
            const errMessage = extractErrorMessage(err)
            setMessage(errMessage && errMessage.length < 120 ? errMessage : GENERIC_ERROR_MESSAGE)
        } finally {
            setBusy(false)
        }
    }, [])

    const handleAcceptInvite = useCallback((payload: AcceptInvitePayload): void => {
        void acceptFamilyInvite(payload)
    }, [acceptFamilyInvite])

    const account = (
        <AccountMenu
            user={auth.user}
            spaces={cloud.spaces}
            row={cloud.row}
            db={cloud.db}
            status={sync.status}
            statusCode={sync.statusCode}
            busy={busy}
            message={message}
            recovering={auth.recovering}
            guestLocal={auth.guestLocal}
            isInstalled={isInstalled}
            versions={cloud.versions}
            setVersions={cloud.setVersions}
            visibleIncoming={invites.visibleIncoming}
            run={run}
            reload={cloud.reloadSpaces}
            confirm={confirm}
            onOpenSpace={(space) => { void run(() => cloud.openSpace(space)) }}
            onAcceptInvite={handleAcceptInvite}
            onDeclineInvite={invites.removeIncomingInvite}
            onLeaveSpace={cloud.handleLeaveSpace}
            onOpenInstallModal={openInstallModal}
            onBackToLanding={() => auth.setGuestLocal(false)}
            onPasswordRecovered={() => auth.setRecovering(false)}
            onSwitchToLocal={() => cloud.switchToLocal(true)}
            onClearDrafts={cloud.clearLocalDrafts}
        />
    )

    if (!auth.authReady) return <AuthLoadingScreen />
    if (!auth.user && !auth.guestLocal) {
        return (
            <Landing
                authForm={<AuthLoginForm run={run} />}
                busy={busy}
                message={message}
                authError={auth.authError}
                hasPendingInvite={Boolean(invites.pendingInviteToken)}
                onDismissError={() => auth.setAuthError('')}
                onTryLocal={() => auth.setGuestLocal(true)}
            />
        )
    }
    if (auth.user && !cloud.db && !cloud.localOverride) {
        return (
            <SpaceBootstrapScreen
                spaceError={cloud.spaceError}
                onRetry={cloud.retryBootstrap}
                onUseLocal={() => cloud.switchToLocal(false)}
                onSignOut={() => { void supabase.auth.signOut({ scope: 'local' }) }}
            />
        )
    }

    const showMigrationBanner = Boolean(
        auth.user && cloud.db && cloud.row?.kind === 'personal' && cloud.row.owner_id === uid
        && !Object.keys(cloud.db.payload.entries).length && !cloud.dismissedMigration && hasLocalPlannerData(localStorage),
    )
    const author = cloud.row?.kind === 'family' ? shortAuthorName(auth.user) : ''

    return (
        <>
            <AccountBanners
                authError={auth.authError}
                onDismissAuthError={() => auth.setAuthError('')}
                inviteError={invites.inviteError}
                onDismissInviteError={() => invites.setInviteError('')}
                user={auth.user}
                pendingInviteToken={invites.pendingInviteToken}
                busy={busy}
                onAcceptInvite={handleAcceptInvite}
                onDiscardPendingInvite={invites.discardPendingInvite}
                visibleIncoming={invites.visibleIncoming}
                run={run}
                onDeclineInvite={invites.removeIncomingInvite}
                showMigrationBanner={showMigrationBanner}
                db={cloud.db}
                onDismissMigration={() => cloud.setDismissedMigration(true)}
                status={sync.status}
                confirm={confirm}
            />
            {children(cloud.db || localStorage, cloud.current?.key || 'local', account, author, uid || null)}
        </>
    )
}
