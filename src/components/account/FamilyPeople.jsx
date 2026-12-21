import { useEffect, useState } from 'react'
import { UserPlus } from 'lucide-react'
import { api } from '../../utils/supabase'
import { buildInviteUrl } from '../../utils/auth'

const primary = 'bg-indigo-600 text-white rounded-xl px-4 py-2 font-semibold'

function buildFallbackMembers(row, uid, currentName) {
    const list = [{
        id: row.owner_id,
        display_name: row.owner_id === uid ? currentName : 'Titular del espacio',
        is_owner: true,
    }]
    row.members.forEach((memberId, index) => {
        list.push({
            id: memberId,
            display_name: memberId === uid ? currentName : `Integrante ${index + 1}`,
            is_owner: false,
        })
    })
    return list
}

export default function FamilyPeople({ row, uid, currentName, db, run, reload, onLeave, confirm }) {
    const isOwner = row.owner_id === uid
    const [profiles, setProfiles] = useState(null)
    const [pendingInvites, setPendingInvites] = useState([])
    const [showInviteForm, setShowInviteForm] = useState(false)
    const [createdLink, setCreatedLink] = useState('')
    useEffect(()=>{
        let valid = true
        api.members(row.id)
            .then(list=>{ if (valid && Array.isArray(list)) setProfiles(list) })
            .catch(()=>{})
        if (isOwner) {
            api.invites(row.id)
                .then(list=>{ if (valid) setPendingInvites(list || []) })
                .catch(()=>{})
        }
        return ()=>{valid=false}
    },[row.id, row.members, isOwner])
    const people = profiles?.length ? profiles : buildFallbackMembers(row, uid, currentName)
    function changeMembers(members) {
        run(async()=>{
            if (db.dirty || !await api.update(row.id,db.revision,{members})) return 'Sincronizá y volvé a abrir el espacio antes de cambiar integrantes.'
            await reload()
            await db.sync(api)
            return 'Integrantes actualizados.'
        })
    }
    return <div className="account-section">
        <p className="account-section-title">Personas en este espacio ({people.length})</p>
        <ul className="account-people-list">
            {people.map(person => <li key={person.id} className="account-person">
                <div className="account-person-meta">
                    <span className="account-person-name">
                        {person.display_name}{person.id === uid ? ' (vos)' : ''}
                    </span>
                </div>
                {person.is_owner
                    ? <span className="account-person-tag">Titular</span>
                    : isOwner && <button type="button" className="account-danger-btn" onClick={async()=>{
                        const ok = await confirm({
                            title: 'Quitar integrante',
                            message: `¿Quitar el acceso de ${person.display_name}?`,
                            confirmLabel: 'Quitar',
                            tone: 'danger',
                        })
                        if (ok) changeMembers(row.members.filter(x=>x!==person.id))
                    }}>Quitar</button>}
            </li>)}
        </ul>
        {isOwner && <>
            {!!pendingInvites.length && <div className="space-y-1.5 pt-1">
                <p className="account-section-title">Invitaciones pendientes ({pendingInvites.length})</p>
                <ul className="account-people-list">
                    {pendingInvites.map(inv=><li key={inv.id} className="account-person">
                        <div className="grid min-w-0 flex-1">
                            <span className="account-person-name">{inv.invited_email || 'Enlace activo (1 uso)'}</span>
                            <span className="account-person-sub">Vence {new Date(inv.expires_at).toLocaleDateString('es-AR')}</span>
                        </div>
                        <button type="button" className="account-danger-btn" onClick={()=>run(async()=>{
                            await api.revokeInvite(inv.id)
                            setPendingInvites(await api.invites(row.id) || [])
                            return 'Invitación revocada.'
                        })}>Revocar</button>
                    </li>)}
                </ul>
            </div>}
            <button type="button" className="account-invite-toggle" aria-expanded={showInviteForm} onClick={()=>setShowInviteForm(v=>!v)}>
                <UserPlus size={16}/>
                <span>{showInviteForm ? 'Cerrar invitación' : 'Invitar persona'}</span>
            </button>
            {showInviteForm && <form className="account-invite-box" onSubmit={event=>{
                event.preventDefault()
                const form = event.currentTarget
                const fields = new FormData(form)
                const spaceLabel = fields.get('spaceLabel')?.trim() || 'Espacio familiar'
                const email = fields.get('inviteEmail')?.trim() || ''
                run(async()=>{
                    const created = await api.createInvite(row.id, email, spaceLabel)
                    const link = buildInviteUrl(window.location.origin, created.token)
                    setCreatedLink(link)
                    setPendingInvites(await api.invites(row.id) || [])
                    form.reset()
                    return email ? `Invitación creada para ${email}.` : 'Enlace de invitación creado.'
                })
            }}>
                <input className="planner-input w-full" maxLength={60} name="spaceLabel" aria-label="Nombre del espacio" placeholder="Nombre del espacio (ej. Casa)"/>
                <input className="planner-input w-full" type="email" name="inviteEmail" aria-label="Correo de Google de la persona" placeholder="Correo de Google (opcional)"/>
                <button className={primary + ' w-full'}>Crear enlace de invitación</button>
            </form>}
            {createdLink && <div className="account-invite-link">
                <p className="break-all font-mono">{createdLink}</p>
                <div className="flex flex-wrap gap-3">
                    <button type="button" className="account-link-btn" onClick={()=>run(async()=>{
                        if (!navigator.clipboard?.writeText) return 'Tu navegador no permite copiar automáticamente.'
                        await navigator.clipboard.writeText(createdLink)
                        return 'Enlace copiado.'
                    })}>Copiar enlace</button>
                    {typeof navigator !== 'undefined' && navigator.share && <button type="button" className="account-link-btn" onClick={()=>run(async()=>{
                        await navigator.share({
                            title: 'Invitación a PresupuestApp',
                            text: 'Sumate a nuestro espacio familiar en PresupuestApp:',
                            url: createdLink,
                        })
                        return 'Enlace compartido.'
                    })}>Compartir</button>}
                </div>
            </div>}
        </>}
        {!isOwner && <button type="button" className="account-danger-btn justify-self-start" onClick={()=>run(async()=>{
            const ok = await confirm({
                title: 'Salir del espacio familiar',
                message: '¿Salir de este espacio familiar? Podrás volver solo si te invitan de nuevo.',
                confirmLabel: 'Salir',
                tone: 'danger',
            })
            if (!ok) return
            await api.leave(row.id)
            await onLeave()
            return 'Saliste del espacio familiar.'
        })}>Salir de este espacio</button>}
    </div>
}
