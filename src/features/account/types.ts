import type { SupabaseUserLike } from '../../types/cloud.ts'
import type { SpaceStorageAdapter, SyncStatusCode } from '../../types/planner.ts'

export type RunTask = (task: () => Promise<string | void>) => Promise<void>

export interface ConfirmOptions {
    title: string
    message: string
    confirmLabel?: string
    cancelLabel?: string
    tone?: 'default' | 'danger'
}

export type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>

export type AuthenticatedUser = SupabaseUserLike & { id: string }

export interface ActiveCloudSpace {
    uid: string
    id: string
    db: SpaceStorageAdapter
    key: number
}

export interface AcceptInvitePayload {
    token?: string
    id?: string
}

export type SyncDisplayStatusCode = SyncStatusCode | 'connecting'
