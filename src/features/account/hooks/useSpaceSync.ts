import { useCallback, useEffect, useRef, useState } from 'react'
import { api, subscribeToSpaceChanges } from '../../../utils/supabase.ts'
import type { SpaceStorageAdapter } from '../../../types/planner.ts'
import type { SyncDisplayStatusCode } from '../types.ts'

export interface UseSpaceSyncOptions {
    db: SpaceStorageAdapter | undefined
    uid: string | undefined
    spaceId?: string
    onNoAccess?: () => void
}

export function useSpaceSync({ db, uid, spaceId, onNoAccess }: UseSpaceSyncOptions) {
    const [status, setStatus] = useState('')
    const [statusCode, setStatusCode] = useState<SyncDisplayStatusCode>('connecting')
    const onNoAccessRef = useRef(onNoAccess)

    useEffect(() => {
        onNoAccessRef.current = onNoAccess
    }, [onNoAccess])

    const markConnecting = useCallback((): void => {
        setStatus('Conectando…')
        setStatusCode('connecting')
    }, [])

    useEffect(() => {
        if (!db) return
        let timer: ReturnType<typeof setTimeout> | undefined
        let realtimeTimer: ReturnType<typeof setTimeout> | undefined
        const sync = (): void => {
            void db.sync(api)
        }
        const unsubscribe = db.subscribe((value, _refresh, code) => {
            setStatus(value)
            if (code) setStatusCode(code)
            if (value === 'Sin acceso' || code === 'no_access') {
                onNoAccessRef.current?.()
            }
            if (value === 'Pendiente') {
                if (timer !== undefined) clearTimeout(timer)
                timer = setTimeout(sync, 1100)
            }
        })
        const unsubscribeRealtime = spaceId
            ? subscribeToSpaceChanges(spaceId, (remoteRev) => {
                if (remoteRev !== null && remoteRev === db.revision) return
                if (realtimeTimer !== undefined) clearTimeout(realtimeTimer)
                realtimeTimer = setTimeout(sync, 350)
            })
            : undefined
        const poll = setInterval(() => {
            if (!document.hidden) sync()
        }, 30000)
        window.addEventListener('online', sync)
        window.addEventListener('focus', sync)
        sync()
        return () => {
            if (timer !== undefined) clearTimeout(timer)
            if (realtimeTimer !== undefined) clearTimeout(realtimeTimer)
            clearInterval(poll)
            unsubscribe()
            unsubscribeRealtime?.()
            window.removeEventListener('online', sync)
            window.removeEventListener('focus', sync)
        }
    }, [db, uid, spaceId])

    return {
        status,
        statusCode,
        markConnecting,
    }
}
