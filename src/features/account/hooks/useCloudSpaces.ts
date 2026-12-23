import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../../../utils/supabase.ts'
import { resolveDefaultSpace } from '../../../utils/auth.ts'
import { clearAccountDrafts, spaceStore } from '../../../utils/sync.ts'
import type {
    SpaceKind,
    SpaceReadResult,
    SpaceRecord,
    SpaceSummary,
    SpaceVersionSummary,
} from '../../../types/cloud.ts'
import type { SpaceStorageAdapter } from '../../../types/planner.ts'
import type { ActiveCloudSpace } from '../types.ts'

const CORRUPT_DRAFT_MESSAGE = 'Se descartó un borrador local dañado y se cargó la última versión de la nube.'
const LAST_SPACE_PREFIX = 'planner_last_space:'

function readLastSpace(id: string): string | null {
    try { return localStorage.getItem(LAST_SPACE_PREFIX + id) } catch { return null }
}

function writeLastSpace(id: string, spaceId: string): void {
    try { localStorage.setItem(LAST_SPACE_PREFIX + id, spaceId) } catch { /* Almacenamiento opcional */ }
}

function clearLastSpace(id: string): void {
    try { localStorage.removeItem(LAST_SPACE_PREFIX + id) } catch { /* Almacenamiento opcional */ }
}

function isSpaceRecord(value: SpaceReadResult | null): value is SpaceRecord {
    return Boolean(
        value
        && value.payload !== undefined
        && value.owner_id !== undefined
        && value.kind !== undefined,
    )
}

export interface UseCloudSpacesOptions {
    uid: string | undefined
    onConnecting?: () => void
    onMessage?: (message: string) => void
    onAfterReload?: () => Promise<void> | void
    onLeaveExtra?: () => Promise<void> | void
}

export function useCloudSpaces({
    uid,
    onConnecting,
    onMessage,
    onAfterReload,
    onLeaveExtra,
}: UseCloudSpacesOptions) {
    const generation = useRef(0)
    const autoOpenedUid = useRef<string | null>(null)
    const [spaces, setSpaces] = useState<SpaceSummary[]>([])
    const [active, setActive] = useState<ActiveCloudSpace | null>(null)
    const [localOverride, setLocalOverride] = useState(false)
    const [spaceError, setSpaceError] = useState('')
    const [dismissedMigration, setDismissedMigration] = useState(false)
    const [retryTick, setRetryTick] = useState(0)
    const [versions, setVersions] = useState<SpaceVersionSummary[]>([])

    const callbacksRef = useRef({ onConnecting, onMessage, onAfterReload, onLeaveExtra })
    useEffect(() => {
        callbacksRef.current = { onConnecting, onMessage, onAfterReload, onLeaveExtra }
    }, [onConnecting, onMessage, onAfterReload, onLeaveExtra])

    const current = active?.uid === uid ? active : null
    const db = current?.db
    const row = current ? spaces.find(s => s.id === current.id) : undefined

    const activateSpace = useCallback((full: SpaceRecord, targetUid: string): SpaceStorageAdapter => {
        const store = spaceStore(localStorage, targetUid, full)
        writeLastSpace(targetUid, full.id)
        autoOpenedUid.current = targetUid
        setSpaceError('')
        setVersions([])
        setActive({ uid: targetUid, id: full.id, db: store, key: ++generation.current })
        callbacksRef.current.onConnecting?.()
        return store
    }, [])

    const reloadSpaces = useCallback(async (): Promise<void> => {
        const list = await api.list()
        setSpaces(list)
        try {
            await callbacksRef.current.onAfterReload?.()
        } catch {
            /* Opcional */
        }
    }, [])

    useEffect(() => {
        if (!uid || localOverride) return
        if (autoOpenedUid.current === uid) return
        let valid = true
        const targetUid = uid
        async function bootstrap(): Promise<void> {
            try {
                let list = await api.list()
                if (!valid) return
                setSpaces(list)
                const target = resolveDefaultSpace(list, targetUid, readLastSpace(targetUid))
                let full: SpaceRecord | null = null
                if (target.action === 'open') {
                    const readTarget = await api.read(target.id, -1)
                    if (!valid) return
                    if (isSpaceRecord(readTarget)) {
                        full = readTarget
                    } else {
                        const fallback = resolveDefaultSpace(
                            list.filter(s => s.id !== target.id),
                            targetUid,
                            null,
                        )
                        if (fallback.action === 'open') {
                            const readFallback = await api.read(fallback.id, -1)
                            if (!valid) return
                            full = isSpaceRecord(readFallback) ? readFallback : null
                        }
                    }
                }
                if (!full) {
                    try {
                        full = await api.create('personal')
                    } catch {
                        list = await api.list()
                        if (!valid) return
                        const personal = list.find(s => s.owner_id === targetUid && s.kind === 'personal')
                        if (!personal) throw new Error('No se pudo crear el espacio personal')
                        const readPersonal = await api.read(personal.id, -1)
                        if (!valid) return
                        full = isSpaceRecord(readPersonal) ? readPersonal : null
                    }
                    if (!valid) return
                    list = await api.list()
                    if (!valid) return
                    setSpaces(list)
                }
                if (!full) throw new Error('Espacio no disponible')
                const store = activateSpace(full, targetUid)
                if (store.recoveredCorruptDraft) {
                    callbacksRef.current.onMessage?.(CORRUPT_DRAFT_MESSAGE)
                }
            } catch {
                if (valid) {
                    setSpaceError('No se pudo abrir tu espacio en la nube. Verificá tu conexión e intentá nuevamente.')
                }
            }
        }
        void bootstrap()
        return () => { valid = false }
    }, [uid, retryTick, localOverride, activateSpace])

    const activateAcceptedSpace = useCallback(async (full: SpaceRecord): Promise<SpaceStorageAdapter> => {
        if (!uid) throw new Error('Sesión no disponible.')
        const prevAutoOpened = autoOpenedUid.current
        autoOpenedUid.current = uid
        try {
            setLocalOverride(false)
            setSpaceError('')
            setVersions([])
            await reloadSpaces()
            return activateSpace(full, uid)
        } catch (err) {
            autoOpenedUid.current = prevAutoOpened
            throw err
        }
    }, [uid, reloadSpaces, activateSpace])

    const openSpace = useCallback(async (space: SpaceKind | SpaceSummary): Promise<string | void> => {
        if (!uid) return 'Sesión no disponible.'
        if (db?.dirty) return 'Sincronizá los cambios pendientes primero.'
        const result = typeof space === 'string'
            ? await api.create(space)
            : await api.read(space.id, -1)
        if (!isSpaceRecord(result)) return 'Espacio no disponible.'
        const store = await activateAcceptedSpace(result)
        if (store.recoveredCorruptDraft) {
            return CORRUPT_DRAFT_MESSAGE
        }
    }, [uid, db, activateAcceptedSpace])

    const retryBootstrap = useCallback((): void => {
        setSpaceError('')
        setRetryTick(t => t + 1)
    }, [])

    const switchToLocal = useCallback((clearLast = false): void => {
        if (clearLast && uid) clearLastSpace(uid)
        setLocalOverride(true)
        if (clearLast) {
            setActive(null)
            setVersions([])
        }
    }, [uid])

    const handleLeaveSpace = useCallback(async (): Promise<void> => {
        if (!uid) return
        clearLastSpace(uid)
        autoOpenedUid.current = null
        setActive(null)
        setVersions([])
        await reloadSpaces()
        await callbacksRef.current.onLeaveExtra?.()
    }, [uid, reloadSpaces])

    const handleNoAccess = useCallback((): void => {
        if (uid) clearLastSpace(uid)
        autoOpenedUid.current = null
        setActive(null)
        setSpaces([])
        setVersions([])
        setSpaceError('El espacio ya no está disponible.')
    }, [uid])

    const clearLocalDrafts = useCallback((): void => {
        if (!uid) return
        clearAccountDrafts(localStorage, uid)
        if (db) {
            autoOpenedUid.current = null
            setActive(null)
            setVersions([])
            setSpaceError('')
            callbacksRef.current.onConnecting?.()
            setRetryTick(t => t + 1)
        }
    }, [uid, db])

    const resetOnSignedIn = useCallback((): void => {
        setLocalOverride(false)
        setDismissedMigration(false)
        setSpaceError('')
    }, [])

    const resetOnSignedOut = useCallback((): void => {
        autoOpenedUid.current = null
        setActive(null)
        setSpaces([])
        setVersions([])
        setSpaceError('')
        setLocalOverride(false)
    }, [])

    return {
        spaces,
        active,
        current,
        db,
        row,
        localOverride,
        spaceError,
        dismissedMigration,
        setDismissedMigration,
        retryTick,
        versions,
        setVersions,
        reloadSpaces,
        openSpace,
        activateAcceptedSpace,
        retryBootstrap,
        switchToLocal,
        handleLeaveSpace,
        handleNoAccess,
        clearLocalDrafts,
        resetOnSignedIn,
        resetOnSignedOut,
    }
}
