import type {
    PlannerBackup,
    PlannerEntries,
    SpaceDeltaReadResult,
    SpaceSyncChanges,
} from './planner.ts'

export type SpaceKind = 'personal' | 'family'

export interface SpaceSummary {
    id: string
    owner_id: string
    kind: SpaceKind
    members: string[]
    revision: number
}

export interface SpaceRecord extends SpaceSummary {
    payload: PlannerBackup
    created_at?: string
    updated_at?: string
}

export interface SpaceReadResult {
    id: string
    revision: number
    members: string[]
    owner_id?: string
    kind?: SpaceKind
    payload?: PlannerBackup
    created_at?: string
    updated_at?: string
}

export interface SpaceVersionSummary {
    revision: number
    saved_at: string
}

export interface FamilyInvite {
    id: string
    space_id?: string
    invited_email: string | null
    space_label: string
    created_at?: string
    expires_at: string
    token?: string
}

export interface SpaceMemberProfile {
    id: string
    display_name: string
    is_owner: boolean
}

export interface NotificationPreferences {
    user_id: string
    email_due_alerts: boolean
    days_before: number
    timezone: string
}

export interface SpaceApi {
    list(): Promise<SpaceSummary[]>
    create(kind: SpaceKind): Promise<SpaceRecord>
    read(id: string, revision: number): Promise<SpaceReadResult | null>
    update(
        id: string,
        revision: number,
        fields: { payload?: PlannerBackup; members?: string[] },
    ): Promise<{ revision: number } | null>
    readDelta(id: string, sinceRevision: number): Promise<SpaceDeltaReadResult | null>
    syncEntries(id: string, revision: number, changes: SpaceSyncChanges): Promise<{ revision: number } | null>
    replaceEntries(id: string, revision: number, entries: PlannerEntries): Promise<{ revision: number } | null>
    versions(id: string): Promise<SpaceVersionSummary[]>
    version(id: string, revision: number): Promise<PlannerBackup>
    leave(id: string): Promise<void>
    members(spaceId: string): Promise<SpaceMemberProfile[]>
    invites(spaceId: string): Promise<FamilyInvite[]>
    incomingInvites(): Promise<FamilyInvite[]>
    createInvite(spaceId: string, email?: string | null, spaceLabel?: string): Promise<FamilyInvite>
    acceptInvite(params: { token?: string | null; id?: string | null }): Promise<string>
    revokeInvite(id: string): Promise<void>
    declineInvite(id: string): Promise<void>
    notificationPrefs(userId: string): Promise<NotificationPreferences | null>
    saveNotificationPrefs(
        userId: string,
        prefs: Omit<NotificationPreferences, 'user_id'>,
    ): Promise<NotificationPreferences>
}

export interface SupabaseUserLike {
    id?: string
    email?: string | null
    app_metadata?: {
        provider?: string
        providers?: string[]
        [key: string]: unknown
    }
    user_metadata?: {
        full_name?: string
        name?: string
        [key: string]: unknown
    }
}

export type DefaultSpaceResolution =
    | { action: 'open'; id: string }
    | { action: 'create'; kind: 'personal' }
