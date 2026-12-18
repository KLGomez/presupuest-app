import {createClient} from '@supabase/supabase-js'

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
    }
)

const spaces = () => supabase.from('planner_spaces')
export const api = {
    async list() {
        const {data} = await spaces().select('id,owner_id,kind,members,revision').throwOnError()
        return data
    },
    async create(kind) {
        const {data} = await spaces().insert({kind}).select().single().throwOnError()
        return data
    },
    async read(id,revision) {
        const {data} = await spaces().select('id,revision,members').eq('id',id).maybeSingle().throwOnError()
        if (!data || data.revision === revision) return data
        return (await spaces().select().eq('id',id).maybeSingle().throwOnError()).data
    },
    async update(id,revision,fields) {
        return (await spaces().update(fields).eq('id',id).eq('revision',revision)
            .select('revision').maybeSingle().throwOnError()).data
    },
    async versions(id) {
        return (await supabase.from('planner_versions').select('revision,saved_at')
            .eq('space_id',id).order('revision',{ascending:false}).throwOnError()).data
    },
    async version(id,revision) {
        return (await supabase.from('planner_versions').select('payload').eq('space_id',id)
            .eq('revision',revision).single().throwOnError()).data.payload
    },
    async leave(id) {
        await supabase.rpc('leave_family_space', {target_space_id:id}).throwOnError()
    },
    async members(spaceId) {
        return (await supabase.rpc('space_member_profiles', {target_space_id:spaceId}).throwOnError()).data
    },
    async invites(spaceId) {
        return (await supabase.from('planner_invites')
            .select('id,space_id,invited_email,space_label,created_at,expires_at')
            .eq('space_id',spaceId)
            .is('used_at',null)
            .is('revoked_at',null)
            .gt('expires_at',new Date().toISOString())
            .order('created_at',{ascending:false})
            .throwOnError()).data
    },
    async incomingInvites() {
        return (await supabase.from('planner_invites')
            .select('id,space_id,invited_email,space_label,created_at,expires_at')
            .is('used_at',null)
            .is('revoked_at',null)
            .gt('expires_at',new Date().toISOString())
            .order('created_at',{ascending:false})
            .throwOnError()).data
    },
    async createInvite(spaceId, email, spaceLabel) {
        return (await supabase.rpc('create_family_invite', {
            target_space_id: spaceId,
            target_email: email || null,
            label: spaceLabel || 'Espacio familiar',
        }).single().throwOnError()).data
    },
    async acceptInvite({ token, id }) {
        return (await supabase.rpc('accept_family_invite', {
            invite_token: token || null,
            invite_id: id || null,
        }).throwOnError()).data
    },
    async revokeInvite(id) {
        await supabase.rpc('revoke_family_invite', {target_invite_id:id}).throwOnError()
    },
    async declineInvite(id) {
        await supabase.rpc('decline_family_invite', {target_invite_id:id}).throwOnError()
    },
    async notificationPrefs(userId) {
        return (await supabase.from('notification_preferences')
            .select('user_id,email_due_alerts,days_before,timezone')
            .eq('user_id', userId)
            .maybeSingle()
            .throwOnError()).data
    },
    async saveNotificationPrefs(userId, { email_due_alerts, days_before, timezone }) {
        return (await supabase.from('notification_preferences')
            .upsert({
                user_id: userId,
                email_due_alerts: Boolean(email_due_alerts),
                days_before: Number(days_before),
                timezone: timezone || 'America/Argentina/Buenos_Aires',
            }, { onConflict: 'user_id' })
            .select('user_id,email_due_alerts,days_before,timezone')
            .single()
            .throwOnError()).data
    },
    async sendTestDueEmail() {
        const { data } = await supabase.auth.getSession()
        const token = data?.session?.access_token
        if (!token) throw new Error('Iniciá sesión para enviar un correo de prueba.')
        const response = await fetch('/api/due-reminders', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ action: 'test' }),
        })
        const payload = await response.json().catch(() => ({}))
        if (!response.ok) {
            throw new Error(payload?.error || 'No se pudo enviar el correo de prueba.')
        }
        return payload?.message || 'Correo de prueba enviado a tu casilla.'
    }
}
