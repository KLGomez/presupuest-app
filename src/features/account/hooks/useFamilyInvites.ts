import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../../../utils/supabase.ts'
import {
    clearPendingInvite,
    readInviteTokenFromUrl,
    readPendingInvite,
} from '../../../utils/auth.ts'
import type {
    FamilyInvite,
    SpaceReadResult,
    SpaceRecord,
    SpaceSummary,
} from '../../../types/cloud.ts'
import type { SpaceStorageAdapter } from '../../../types/planner.ts'
import type { AcceptInvitePayload } from '../types.ts'

const CORRUPT_DRAFT_MESSAGE = 'Se descartó un borrador local dañado y se cargó la última versión de la nube.'
const JOINED_FAMILY_MESSAGE = 'Te uniste al espacio familiar.'

function isSpaceRecord(value: SpaceReadResult | null): value is SpaceRecord {
    return Boolean(
        value
        && value.payload !== undefined
        && value.owner_id !== undefined
        && value.kind !== undefined,
    )
}

export interface UseFamilyInvitesOptions {
    uid: string | undefined
    spaces: ReadonlyArray<SpaceSummary>
    retryTick: number
    setBusy?: (busy: boolean) => void
    onMessage?: (message: string) => void
    onSpaceAccepted: (full: SpaceRecord) => Promise<SpaceStorageAdapter>
}

export function useFamilyInvites({
    uid,
    spaces,
    retryTick,
    setBusy,
    onMessage,
    onSpaceAccepted,
}: UseFamilyInvitesOptions) {
    const [pendingInviteToken, setPendingInviteToken] = useState<string>(() => {
        if (typeof window === 'undefined') return ''
        return readInviteTokenFromUrl(window.location.search) || readPendingInvite(sessionStorage)
    })
    const [incomingInvites, setIncomingInvites] = useState<FamilyInvite[]>([])
    const [inviteError, setInviteError] = useState('')

    const callbacksRef = useRef({ setBusy, onMessage, onSpaceAccepted })
    useEffect(() => {
        callbacksRef.current = { setBusy, onMessage, onSpaceAccepted }
    }, [setBusy, onMessage, onSpaceAccepted])

    useEffect(() => {
        if (!uid) return
        let valid = true
        api.incomingInvites()
            .then(list => {
                if (valid) setIncomingInvites(list || [])
            })
            .catch(() => {
                /* Opcional */
            })
        return () => { valid = false }
    }, [uid, retryTick])

    const reloadIncomingInvites = useCallback(async (): Promise<void> => {
        try {
            const list = await api.incomingInvites()
            setIncomingInvites(list || [])
        } catch {
            /* Opcional */
        }
    }, [])

    const acceptFamilyInvite = useCallback(async (payload: AcceptInvitePayload): Promise<string | void> => {
        callbacksRef.current.setBusy?.(true)
        setInviteError('')
        try {
            const spaceId = await api.acceptInvite(payload)
            if (payload.token) {
                clearPendingInvite(sessionStorage)
                setPendingInviteToken('')
            }
            const result = await api.read(spaceId, -1)
            if (!isSpaceRecord(result)) throw new Error('Espacio no disponible.')
            const store = await callbacksRef.current.onSpaceAccepted(result)
            await reloadIncomingInvites()
            const msg = store.recoveredCorruptDraft ? CORRUPT_DRAFT_MESSAGE : JOINED_FAMILY_MESSAGE
            callbacksRef.current.onMessage?.(msg)
            return msg
        } catch (err) {
            const errMessage = err instanceof Error ? err.message : ''
            setInviteError(
                errMessage && errMessage.length < 120
                    ? errMessage
                    : 'No se pudo aceptar la invitación. Verificá que siga vigente y que corresponda a tu cuenta.',
            )
        } finally {
            callbacksRef.current.setBusy?.(false)
        }
    }, [reloadIncomingInvites])

    const discardPendingInvite = useCallback((): void => {
        clearPendingInvite(sessionStorage)
        setPendingInviteToken('')
    }, [])

    const removeIncomingInvite = useCallback((id: string): void => {
        setIncomingInvites(list => list.filter(x => x.id !== id))
    }, [])

    const resetInvites = useCallback((): void => {
        setIncomingInvites([])
        setInviteError('')
    }, [])

    const visibleIncoming = useMemo(
        () => (uid ? incomingInvites.filter(inv => !spaces.some(s => s.id === inv.space_id)) : []),
        [uid, incomingInvites, spaces],
    )

    return {
        pendingInviteToken,
        incomingInvites,
        inviteError,
        setInviteError,
        visibleIncoming,
        reloadIncomingInvites,
        acceptFamilyInvite,
        discardPendingInvite,
        removeIncomingInvite,
        resetInvites,
    }
}
