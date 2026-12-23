import { useEffect, useRef, useState } from 'react'
import { supabase } from '../../../utils/supabase.ts'
import {
    readInviteTokenFromUrl,
    readOAuthCallbackError,
    savePendingInvite,
} from '../../../utils/auth.ts'
import type { AuthenticatedUser } from '../types.ts'

export interface UseAuthSessionOptions {
    onSignedIn?: () => void
    onSignedOut?: () => void
}

export function useAuthSession({ onSignedIn, onSignedOut }: UseAuthSessionOptions = {}) {
    const [initialAuthError] = useState<string>(() => (
        typeof window !== 'undefined'
            ? readOAuthCallbackError(window.location.search, window.location.hash)
            : ''
    ))
    const [authReady, setAuthReady] = useState(false)
    const [user, setUser] = useState<AuthenticatedUser | null>(null)
    const [authError, setAuthError] = useState(initialAuthError)
    const [recovering, setRecovering] = useState(false)
    const [guestLocal, setGuestLocal] = useState(false)

    const callbacksRef = useRef<UseAuthSessionOptions>({ onSignedIn, onSignedOut })
    useEffect(() => {
        callbacksRef.current = { onSignedIn, onSignedOut }
    }, [onSignedIn, onSignedOut])

    useEffect(() => {
        if (typeof window === 'undefined') return
        const urlInvite = readInviteTokenFromUrl(window.location.search)
        const hasAuthErr = Boolean(readOAuthCallbackError(window.location.search, window.location.hash))
        if (urlInvite) savePendingInvite(sessionStorage, urlInvite)
        if (urlInvite || hasAuthErr) {
            window.history.replaceState({}, '', window.location.pathname)
        }
    }, [])

    useEffect(() => {
        const { data } = supabase.auth.onAuthStateChange((event, session) => {
            setAuthReady(true)
            setUser(session?.user ?? null)
            if (session) {
                setAuthError('')
                setGuestLocal(false)
                callbacksRef.current.onSignedIn?.()
            }
            if (event === 'PASSWORD_RECOVERY') {
                setRecovering(true)
            }
            if (!session) {
                setRecovering(false)
                callbacksRef.current.onSignedOut?.()
            }
        })
        return () => {
            data.subscription.unsubscribe()
        }
    }, [])

    return {
        authReady,
        user,
        authError,
        setAuthError,
        recovering,
        setRecovering,
        guestLocal,
        setGuestLocal,
        initialAuthError,
    }
}
