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
    }
}
