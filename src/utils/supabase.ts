import { createClient } from '@supabase/supabase-js'
import type {
    FamilyInvite,
    NotificationPreferences,
    SpaceApi,
    SpaceKind,
    SpaceMemberProfile,
    SpaceReadResult,
    SpaceRecord,
    SpaceSummary,
    SpaceVersionSummary,
} from '../types/cloud.ts'
import type {
    PlannerBackup,
    PlannerEntries,
    SpaceDeltaReadResult,
    SpaceSyncChanges,
} from '../types/planner.ts'

// These two client identifiers are public. Access is enforced by database policies.
export const supabase = createClient(
    import.meta.env.VITE_SUPABASE_URL || 'https://oqqfxpgazlqicbnitpwh.supabase.co',
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_U71HAJ3HqX4oA2zV_kk-eQ_DivrytzP',
    {
        auth: {
            flowType: 'pkce',
            detectSessionInUrl: true,
            persistSession: true,
            autoRefreshToken: true,
        },
    },
)

const spaces = () => supabase.from('planner_spaces')

function isMissingRpcError(err: unknown): boolean {
    if (!err || typeof err !== 'object') return false
    const code = 'code' in err ? err.code : undefined
    return code === 'PGRST202' || code === '42883'
}

let deltaRpcUnavailable = false

async function readDeltaFallback(id: string, sinceRevision: number): Promise<SpaceDeltaReadResult | null> {
    const { data } = await spaces()
        .select('id,owner_id,kind,members,revision')
        .eq('id', id)
        .maybeSingle()
        .throwOnError()
    if (!data) return null
    if (data.revision === sinceRevision) {
        return {
            id: data.id as string,
            revision: data.revision as number,
            members: data.members as string[],
            owner_id: data.owner_id as string,
            kind: data.kind as SpaceKind,
            unchanged: true,
        }
    }
    const { data: full } = await spaces().select().eq('id', id).maybeSingle().throwOnError()
    if (!full) return null
    const record = full as SpaceRecord
    return {
        id: record.id,
        revision: record.revision,
        members: record.members,
        owner_id: record.owner_id,
        kind: record.kind,
        unchanged: false,
        full: true,
        entries: record.payload.entries,
    }
}

function createMissingRpcError(): Error & { code: string } {
    const err = new Error('Delta RPC unavailable') as Error & { code: string }
    err.code = 'PGRST202'
    return err
}

export const api: SpaceApi = {
    async list(): Promise<SpaceSummary[]> {
        const { data } = await spaces().select('id,owner_id,kind,members,revision').throwOnError()
        return data as SpaceSummary[]
    },
    async create(kind: SpaceKind): Promise<SpaceRecord> {
        const { data } = await spaces().insert({ kind }).select().single().throwOnError()
        return data as SpaceRecord
    },
    async read(id: string, revision: number): Promise<SpaceReadResult | null> {
        const { data } = await spaces().select('id,revision,members').eq('id', id).maybeSingle().throwOnError()
        if (!data || data.revision === revision) return data as SpaceReadResult | null
        return (await spaces().select().eq('id', id).maybeSingle().throwOnError()).data as SpaceReadResult | null
    },
    async update(
        id: string,
        revision: number,
        fields: { payload?: PlannerBackup; members?: string[] },
    ): Promise<{ revision: number } | null> {
        return (await spaces().update(fields).eq('id', id).eq('revision', revision)
            .select('revision').maybeSingle().throwOnError()).data as { revision: number } | null
    },
    async readDelta(id: string, sinceRevision: number): Promise<SpaceDeltaReadResult | null> {
        if (deltaRpcUnavailable) return readDeltaFallback(id, sinceRevision)
        try {
            const { data } = await supabase
                .rpc('read_space_delta', {
                    target_space_id: id,
                    since_revision: sinceRevision,
                })
                .throwOnError()
            return (data as SpaceDeltaReadResult | null) ?? null
        } catch (err) {
            if (!isMissingRpcError(err)) throw err
            deltaRpcUnavailable = true
            return readDeltaFallback(id, sinceRevision)
        }
    },
    async syncEntries(
        id: string,
        revision: number,
        { upserts, deletes }: SpaceSyncChanges,
    ): Promise<{ revision: number } | null> {
        if (deltaRpcUnavailable) throw createMissingRpcError()
        try {
            const { data } = await supabase
                .rpc('sync_space_entries', {
                    target_space_id: id,
                    expected_revision: revision,
                    upserts,
                    deletes,
                })
                .throwOnError()
            if (typeof data === 'number') return { revision: data }
            return null
        } catch (err) {
            if (isMissingRpcError(err)) deltaRpcUnavailable = true
            throw err
        }
    },
    async replaceEntries(
        id: string,
        revision: number,
        entries: PlannerEntries,
    ): Promise<{ revision: number } | null> {
        if (deltaRpcUnavailable) throw createMissingRpcError()
        try {
            const { data } = await supabase
                .rpc('replace_space_entries', {
                    target_space_id: id,
                    expected_revision: revision,
                    entries,
                })
                .throwOnError()
            if (typeof data === 'number') return { revision: data }
            return null
        } catch (err) {
            if (isMissingRpcError(err)) deltaRpcUnavailable = true
            throw err
        }
    },
    async versions(id: string): Promise<SpaceVersionSummary[]> {
        return (await supabase.from('planner_versions').select('revision,saved_at')
            .eq('space_id', id).order('revision', { ascending: false }).throwOnError()).data as SpaceVersionSummary[]
    },
    async version(id: string, revision: number): Promise<PlannerBackup> {
        return (await supabase.from('planner_versions').select('payload').eq('space_id', id)
            .eq('revision', revision).single().throwOnError()).data.payload as PlannerBackup
    },
    async leave(id: string): Promise<void> {
        await supabase.rpc('leave_family_space', { target_space_id: id }).throwOnError()
    },
    async members(spaceId: string): Promise<SpaceMemberProfile[]> {
        return (await supabase.rpc('space_member_profiles', { target_space_id: spaceId }).throwOnError()).data as SpaceMemberProfile[]
    },
    async invites(spaceId: string): Promise<FamilyInvite[]> {
        return (await supabase.from('planner_invites')
            .select('id,space_id,invited_email,space_label,created_at,expires_at')
            .eq('space_id', spaceId)
            .is('used_at', null)
            .is('revoked_at', null)
            .gt('expires_at', new Date().toISOString())
            .order('created_at', { ascending: false })
            .throwOnError()).data as FamilyInvite[]
    },
    async incomingInvites(): Promise<FamilyInvite[]> {
        return (await supabase.from('planner_invites')
            .select('id,space_id,invited_email,space_label,created_at,expires_at')
            .is('used_at', null)
            .is('revoked_at', null)
            .gt('expires_at', new Date().toISOString())
            .order('created_at', { ascending: false })
            .throwOnError()).data as FamilyInvite[]
    },
    async createInvite(spaceId: string, email?: string | null, spaceLabel?: string): Promise<FamilyInvite> {
        return (await supabase.rpc('create_family_invite', {
            target_space_id: spaceId,
            target_email: email || null,
            label: spaceLabel || 'Espacio familiar',
        }).single().throwOnError()).data as FamilyInvite
    },
    async acceptInvite({ token, id }: { token?: string | null; id?: string | null }): Promise<string> {
        return (await supabase.rpc('accept_family_invite', {
            invite_token: token || null,
            invite_id: id || null,
        }).throwOnError()).data as string
    },
    async revokeInvite(id: string): Promise<void> {
        await supabase.rpc('revoke_family_invite', { target_invite_id: id }).throwOnError()
    },
    async declineInvite(id: string): Promise<void> {
        await supabase.rpc('decline_family_invite', { target_invite_id: id }).throwOnError()
    },
    async notificationPrefs(userId: string): Promise<NotificationPreferences | null> {
        return (await supabase.from('notification_preferences')
            .select('user_id,email_due_alerts,days_before,timezone')
            .eq('user_id', userId)
            .maybeSingle()
            .throwOnError()).data as NotificationPreferences | null
    },
    async saveNotificationPrefs(
        userId: string,
        { email_due_alerts, days_before, timezone }: Omit<NotificationPreferences, 'user_id'>,
    ): Promise<NotificationPreferences> {
        return (await supabase.from('notification_preferences')
            .upsert({
                user_id: userId,
                email_due_alerts: Boolean(email_due_alerts),
                days_before: Number(days_before),
                timezone: timezone || 'America/Argentina/Buenos_Aires',
            }, { onConflict: 'user_id' })
            .select('user_id,email_due_alerts,days_before,timezone')
            .single()
            .throwOnError()).data as NotificationPreferences
    },
}

export function subscribeToSpaceChanges(
    spaceId: string,
    onRemoteChange: (remoteRevision: number | null) => void,
): () => void {
    try {
        const channel = supabase
            .channel('space-rev:' + spaceId)
            .on<{ revision?: unknown }>(
                'postgres_changes',
                {
                    event: 'UPDATE',
                    schema: 'public',
                    table: 'planner_spaces',
                    filter: 'id=eq.' + spaceId,
                },
                (payload) => {
                    const rev = payload.new
                        && typeof payload.new === 'object'
                        && 'revision' in payload.new
                        && typeof payload.new.revision === 'number'
                        ? payload.new.revision
                        : null
                    onRemoteChange(rev)
                },
            )
            .subscribe()

        return () => {
            try {
                void supabase.removeChannel(channel)
            } catch {
                /* noop */
            }
        }
    } catch {
        return () => {
            /* noop */
        }
    }
}
