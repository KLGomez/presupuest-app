import {Check, ChevronDown, Home, LogOut, Plus, UserPlus, UserRound, Users} from 'lucide-react'
import {useEffect, useState, useRef} from 'react'
import Landing from './Landing'
import {api,supabase} from '../utils/supabase'
import {buildInviteUrl,clearPendingInvite,friendlyUserName,googleOAuthOptions,hasLocalPlannerData,readInviteTokenFromUrl,readOAuthCallbackError,readPendingInvite,resolveDefaultSpace,savePendingInvite,shortAuthorName,spaceDisplayLabel,userInitials} from '../utils/auth'
import {clearAccountDrafts,spaceStore} from '../utils/sync'
import {backup} from '../utils/planner'

const button = 'text-indigo-700 dark:text-indigo-300 underline py-2 px-1 font-semibold'
const primary = 'bg-indigo-600 text-white rounded-xl px-4 py-2 font-semibold'
const lastSpaceKey = id => 'planner_last_space:' + id

function readLastSpace(id) {
    try { return localStorage.getItem(lastSpaceKey(id)) } catch { return null }
}
function writeLastSpace(id, spaceId) {
    try { localStorage.setItem(lastSpaceKey(id), spaceId) } catch { /* Almacenamiento opcional */ }
}
function clearLastSpace(id) {
    try { localStorage.removeItem(lastSpaceKey(id)) } catch { /* Almacenamiento opcional */ }
}

function GoogleIcon() {
    return <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
        <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
        <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
    </svg>
}

function Login({run}) {
    return <>
        <button type="button" className="google-btn" onClick={()=>run(async()=>{
            const {error} = await supabase.auth.signInWithOAuth(googleOAuthOptions(window.location.origin))
            if (error) return 'No se pudo iniciar con Google. Verificá tu conexión o que el acceso con Google esté habilitado.'
            return 'Redirigiendo a Google…'
        })}>
            <GoogleIcon/>
            <span>Continuar con Google</span>
        </button>
        <div className="auth-divider"><span>o con tu correo</span></div>
        <form className="flex flex-wrap gap-2" onSubmit={event=>{
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        const signup = event.nativeEvent.submitter?.value === 'signup'
        const credentials = {email:form.get('email').trim(),password:form.get('password')}
        run(async()=>{
            const {error,data} = signup ? await supabase.auth.signUp({...credentials, options:{emailRedirectTo:window.location.origin}})
                : await supabase.auth.signInWithPassword(credentials)
            if (error) return 'No se pudo ingresar. Revisá tu correo, contraseña y confirmación de cuenta.'
            return data.session ? '' : 'Revisá tu correo para confirmar el registro y luego iniciá sesión.'
        })
    }}>
        <input required className="planner-input" type="email" name="email" autoComplete="email" placeholder="Correo" aria-label="Correo"/>
        <input required className="planner-input" minLength={8} name="password" type="password" autoComplete="current-password" placeholder="Contraseña (8 o más)" aria-label="Contraseña"/>
        <button className={primary}>Ingresar</button>
        <button className={button} value="signup">Crear cuenta</button>
        <button type="button" className={button} onClick={event=>{
            const email = event.currentTarget.form?.elements.email?.value.trim()
            if (!email) {
                run(async()=>'Ingresá tu correo arriba para restablecer la contraseña.')
                return
            }
            run(async()=>{
                const {error} = await supabase.auth.resetPasswordForEmail(email, {redirectTo:window.location.origin})
                if (error) return 'No se pudo enviar el correo de recuperación. Intentá más tarde.'
                return 'Si el correo está registrado, enviamos un enlace para restablecer la contraseña.'
            })
        }}>¿Olvidaste tu contraseña?</button>
    </form>
    </>
}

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

function FamilyPeople({row, uid, currentName, db, run, reload, onLeave}) {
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
                    : isOwner && <button type="button" className="account-danger-btn" onClick={()=>{
                        if (window.confirm(`¿Quitar el acceso de ${person.display_name}?`)) {
                            changeMembers(row.members.filter(x=>x!==person.id))
                        }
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
            if (!window.confirm('¿Salir de este espacio familiar? Podrás volver solo si te invitan de nuevo.')) return
            await api.leave(row.id)
            await onLeave()
            return 'Saliste del espacio familiar.'
        })}>Salir de este espacio</button>}
    </div>
}

export default function Account({children}) {
    const generation = useRef(0)
    const autoOpenedUid = useRef(null)
    const [authReady,setAuthReady] = useState(false)
    const [user,setUser] = useState(null)
    const [spaces,setSpaces] = useState([])
    const [active,setActive] = useState(null)
    const [status,setStatus] = useState('')
    const [authError,setAuthError] = useState(()=>typeof window !== 'undefined' ? readOAuthCallbackError(window.location.search, window.location.hash) : '')
    const [message,setMessage] = useState(()=>typeof window !== 'undefined' ? readOAuthCallbackError(window.location.search, window.location.hash) : '')
    const [busy,setBusy] = useState(false)
    const [recovering,setRecovering] = useState(false)
    const [guestLocal,setGuestLocal] = useState(false)
    const [localOverride,setLocalOverride] = useState(false)
    const [spaceError,setSpaceError] = useState('')
    const [dismissedMigration,setDismissedMigration] = useState(false)
    const [retryTick,setRetryTick] = useState(0)
    const [versions,setVersions] = useState([])
    const [pendingInviteToken,setPendingInviteToken] = useState(()=>{
        if (typeof window === 'undefined') return ''
        return readInviteTokenFromUrl(window.location.search) || readPendingInvite(sessionStorage)
    })
    const [incomingInvites,setIncomingInvites] = useState([])
    const [inviteError,setInviteError] = useState('')
    const uid = user?.id
    const current = active?.uid === uid ? active : null
    const db = current?.db
    const row = spaces.find(s=>s.id === current?.id)
    async function run(task) {
        setBusy(true)
        setMessage('')
        try { setMessage(await task() || '') }
        catch (err) { setMessage(err?.message && err.message.length < 120 ? err.message : 'No se pudo completar la operación. Revisá la conexión, los permisos y el almacenamiento.') }
        finally { setBusy(false) }
    }
    useEffect(()=>{
        if (typeof window === 'undefined') return
        const urlInvite = readInviteTokenFromUrl(window.location.search)
        const hasAuthErr = Boolean(readOAuthCallbackError(window.location.search, window.location.hash))
        if (urlInvite) savePendingInvite(sessionStorage, urlInvite)
        if (urlInvite || hasAuthErr) {
            window.history.replaceState({}, '', window.location.pathname)
        }
    },[])
    useEffect(()=>{
        const {data} = supabase.auth.onAuthStateChange((event,session)=>{
            setAuthReady(true)
            setUser(session?.user || null)
            if (session) {
                setAuthError('')
                setGuestLocal(false)
                setLocalOverride(false)
                setDismissedMigration(false)
                setSpaceError('')
            }
            if (event === 'PASSWORD_RECOVERY') setRecovering(true)
            if (!session) {
                autoOpenedUid.current = null
                setActive(null)
                setSpaces([])
                setVersions([])
                setRecovering(false)
                setSpaceError('')
                setLocalOverride(false)
                setIncomingInvites([])
                setInviteError('')
            }
        })
        return ()=>data.subscription.unsubscribe()
    },[])
    useEffect(()=>{
        if (!uid) return
        let valid = true
        api.incomingInvites().then(list=>{ if (valid) setIncomingInvites(list || []) }).catch(()=>{})
        return ()=>{valid=false}
    },[uid, retryTick])
    useEffect(()=>{
        if (!uid || localOverride) return
        if (autoOpenedUid.current === uid) return
        let valid = true
        async function bootstrap() {
            try {
                let list = await api.list()
                if (!valid) return
                setSpaces(list)
                const target = resolveDefaultSpace(list, uid, readLastSpace(uid))
                let full = null
                if (target.action === 'open') {
                    full = await api.read(target.id)
                    if (!valid) return
                    if (!full) {
                        const fallback = resolveDefaultSpace(list.filter(s => s.id !== target.id), uid, null)
                        full = fallback.action === 'open' ? await api.read(fallback.id) : null
                    }
                }
                if (!full) {
                    try {
                        full = await api.create('personal')
                    } catch {
                        list = await api.list()
                        if (!valid) return
                        const personal = list.find(s => s.owner_id === uid && s.kind === 'personal')
                        if (!personal) throw new Error('No se pudo crear el espacio personal')
                        full = await api.read(personal.id)
                    }
                    if (!valid) return
                    list = await api.list()
                    if (!valid) return
                    setSpaces(list)
                }
                if (!full) throw new Error('Espacio no disponible')
                const store = spaceStore(localStorage, uid, full)
                writeLastSpace(uid, full.id)
                autoOpenedUid.current = uid
                setSpaceError('')
                setVersions([])
                setActive({uid, id:full.id, db:store, key:++generation.current})
                setStatus('Conectando…')
            } catch {
                if (valid) setSpaceError('No se pudo abrir tu espacio en la nube. Verificá tu conexión e intentá nuevamente.')
            }
        }
        bootstrap()
        return ()=>{valid=false}
    },[uid, retryTick, localOverride])
    useEffect(()=>{
        if (!db) return
        let timer
        const sync = ()=>db.sync(api)
        const unsubscribe = db.subscribe(value=>{
            setStatus(value)
            if (value === 'Sin acceso') {
                clearLastSpace(uid)
                autoOpenedUid.current = null
                setActive(null)
                setSpaces([])
                setVersions([])
                setSpaceError('El espacio ya no está disponible.')
            }
            if (value === 'Pendiente') {
                clearTimeout(timer)
                timer = setTimeout(sync,1100)
            }
        })
        const poll = setInterval(()=>{if (!document.hidden) sync()},30000)
        window.addEventListener('online',sync)
        window.addEventListener('focus',sync)
        sync()
        return ()=>{
            clearTimeout(timer)
            clearInterval(poll)
            unsubscribe()
            window.removeEventListener('online',sync)
            window.removeEventListener('focus',sync)
        }
    },[db,uid])
    async function reload(){
        setSpaces(await api.list())
        try { setIncomingInvites(await api.incomingInvites() || []) } catch { /* Opcional */ }
    }
    async function acceptFamilyInvite(payload) {
        setBusy(true)
        setInviteError('')
        try {
            const spaceId = await api.acceptInvite(payload)
            if (payload.token) {
                clearPendingInvite(sessionStorage)
                setPendingInviteToken('')
            }
            const full = await api.read(spaceId)
            if (!full) throw new Error('Espacio no disponible.')
            const store = spaceStore(localStorage, uid, full)
            writeLastSpace(uid, full.id)
            autoOpenedUid.current = uid
            setLocalOverride(false)
            setSpaceError('')
            setVersions([])
            await reload()
            setActive({uid, id:full.id, db:store, key:++generation.current})
            setStatus('Conectando…')
            setMessage('Te uniste al espacio familiar.')
        } catch (err) {
            setInviteError(err?.message && err.message.length < 120 ? err.message : 'No se pudo aceptar la invitación. Verificá que siga vigente y que corresponda a tu cuenta.')
        } finally {
            setBusy(false)
        }
    }
    function open(space) {
        run(async()=>{
            if (db?.dirty) return 'Sincronizá los cambios pendientes primero.'
            const full = typeof space === 'string' ? await api.create(space) : await api.read(space.id)
            if (!full) return 'Espacio no disponible.'
            const store = spaceStore(localStorage,uid,full)
            writeLastSpace(uid,full.id)
            autoOpenedUid.current = uid
            setLocalOverride(false)
            setSpaceError('')
            setVersions([])
            await reload()
            setActive({uid,id:full.id,db:store,key:++generation.current})
            setStatus('Conectando…')
        })
    }
    const visibleIncoming = user ? incomingInvites.filter(inv => !spaces.some(s => s.id === inv.space_id)) : []
    const badge = db ? (row?.kind === 'family' ? 'Familia' : 'Personal') : (user ? 'Local' : '')
    const currentName = friendlyUserName(user)
    const initials = userInitials(user)
    const activeSpaceLabel = db ? spaceDisplayLabel(row, uid, spaces) : 'Datos locales'
    const isSynced = status === 'Sincronizado'
    const needsSync = Boolean(db && (status === 'Pendiente' || status === 'Error' || status === 'Sin conexión'))
    const ownsFamily = spaces.some(s => s.owner_id === uid && s.kind === 'family')
    const ownsPersonal = spaces.some(s => s.owner_id === uid && s.kind === 'personal')
    const canOfferLocalCopy = Boolean(
        db && row?.kind === 'personal' && row.owner_id === uid
        && !Object.keys(db.payload.entries).length && hasLocalPlannerData(localStorage)
    )
    const account = <details className="tool-menu account">
        <summary aria-label="Mi cuenta" title={status || 'Mi cuenta'}>
            <UserRound/>{badge && <span className="account-badge">{badge}</span>}{db && <i className={isSynced?'ok':''}/>}
        </summary>
        <div className={user ? 'tool-body account-popover' : 'tool-body'}>
            {!user ? <>
                <h3>Ingresar a la nube</h3>
                <p className="text-xs opacity-80 mt-1">Los datos actuales están en este dispositivo.</p>
                <fieldset disabled={busy} className="space-y-2 py-3 min-w-0">
                    <Login run={run}/>
                    {guestLocal && <button type="button" className={button + ' block mt-2'} onClick={()=>setGuestLocal(false)}>Volver a la portada</button>}
                </fieldset>
                <p role="status" className="account-status-msg">{busy ? 'Procesando…' : message}</p>
            </> : <fieldset disabled={busy} className="min-w-0">
                <div className="account-profile">
                    <div className="account-avatar" aria-hidden="true">{initials}</div>
                    <div className="account-profile-info">
                        <span className="account-profile-name">{currentName}</span>
                        <span className="account-profile-meta">
                            {db && <span className={isSynced ? 'account-status-dot ok' : 'account-status-dot'} aria-hidden="true"/>}
                            <span>{db ? `${activeSpaceLabel} · ${status || 'Conectando…'}` : 'Datos locales'}</span>
                            {needsSync && <button type="button" className="account-link-btn" onClick={()=>db.sync(api)}>Sincronizar</button>}
                        </span>
                    </div>
                </div>
                {recovering && <form className="flex flex-wrap gap-2 py-3 border-b border-[var(--line)]" onSubmit={event=>{
                    event.preventDefault()
                    const password = new FormData(event.currentTarget).get('newPassword')
                    run(async()=>{
                        const {error} = await supabase.auth.updateUser({password})
                        if (error) return 'No se pudo actualizar la contraseña.'
                        setRecovering(false)
                        return 'Contraseña actualizada.'
                    })
                }}>
                    <input required className="planner-input grow" minLength={8} name="newPassword" type="password" autoComplete="new-password" placeholder="Nueva contraseña (8 o más)" aria-label="Nueva contraseña"/>
                    <button className={primary}>Guardar clave</button>
                </form>}
                <div className="account-section">
                    <p className="account-section-title">Mis espacios</p>
                    <div className="account-spaces">
                        {spaces.map(s=>{
                            const isActive = row?.id === s.id
                            return <button key={s.id} type="button" className="account-space-btn" aria-current={isActive ? 'true' : undefined} onClick={()=>{ if (!isActive) open(s) }}>
                                <span className="account-space-btn-label">
                                    {s.kind === 'family' ? <Users size={15}/> : <Home size={15}/>}
                                    <span>{spaceDisplayLabel(s, uid, spaces)}</span>
                                </span>
                                {isActive && <Check size={16}/>}
                            </button>
                        })}
                        {!ownsPersonal && <button type="button" className="account-space-btn account-space-btn-add" onClick={()=>open('personal')}>
                            <Plus size={15}/>
                            <span>Crear espacio personal</span>
                        </button>}
                        {!ownsFamily && <button type="button" className="account-space-btn account-space-btn-add" onClick={()=>open('family')}>
                            <Plus size={15}/>
                            <span>Crear espacio familiar</span>
                        </button>}
                    </div>
                </div>
                {row?.kind === 'family' && db && <FamilyPeople
                    key={row.id}
                    row={row}
                    uid={uid}
                    currentName={currentName}
                    db={db}
                    run={run}
                    reload={reload}
                    onLeave={async()=>{
                        clearLastSpace(uid)
                        autoOpenedUid.current = null
                        setActive(null)
                        setVersions([])
                        await reload()
                    }}
                />}
                {row?.kind !== 'family' && !!visibleIncoming.length && <div className="account-section">
                    <p className="account-section-title">Invitaciones recibidas ({visibleIncoming.length})</p>
                    <ul className="account-people-list">
                        {visibleIncoming.map(inv=><li key={inv.id} className="account-person">
                            <span className="account-person-name">{inv.space_label}</span>
                            <div className="flex items-center gap-2 shrink-0">
                                <button type="button" className="account-link-btn" onClick={()=>acceptFamilyInvite({id:inv.id})}>Unirme</button>
                                <button type="button" className="account-danger-btn" onClick={()=>run(async()=>{
                                    await api.declineInvite(inv.id)
                                    setIncomingInvites(list=>list.filter(x=>x.id!==inv.id))
                                    return 'Invitación rechazada.'
                                })}>Rechazar</button>
                            </div>
                        </li>)}
                    </ul>
                </div>}
                <details className="account-advanced">
                    <summary>
                        <span>Opciones avanzadas</span>
                        <ChevronDown/>
                    </summary>
                    <div className="account-advanced-body">
                        {row?.owner_id === uid && db && <button type="button" className="account-advanced-item" onClick={()=>run(async()=>{
                            const history = await api.versions(row.id)
                            setVersions(history)
                            if (!history.length) return 'Todavía no hay copias automáticas.'
                        })}>Ver copias automáticas</button>}
                        {!!versions.length && <div className="account-versions">
                            {versions.map(v=><button type="button" className="account-link-btn" key={v.revision} onClick={()=>run(async()=>{
                                const copy = await api.version(row.id,v.revision)
                                if (db.dirty) return 'Sincronizá los cambios antes de restaurar.'
                                if (window.confirm('¿Reemplazar todo el espacio con esta versión?')) db.replace(copy)
                            })}>Restaurar versión {v.revision} · {new Date(v.saved_at).toLocaleString('es-AR')}</button>)}
                        </div>}
                        {canOfferLocalCopy && <button type="button" className="account-advanced-item" onClick={()=>run(async()=>{
                            const copy = backup(localStorage)
                            if (!Object.keys(copy.entries).length) return 'No hay registros locales.'
                            if (window.confirm('¿Copiar todos los meses, categorías y tarjetas locales a tu espacio personal? El original quedará en este navegador.')) db.replace(copy)
                        })}>Copiar datos locales a la nube</button>}
                        {db && <button type="button" className="account-advanced-item" onClick={()=>db.sync(api)}>Sincronizar ahora</button>}
                        <button type="button" className="account-advanced-item" onClick={()=>run(reload)}>Actualizar espacios</button>
                        {db && <button type="button" className="account-advanced-item" onClick={()=>{
                            if (!db.dirty || window.confirm('Los cambios pendientes se enviarán al volver a abrir el espacio. ¿Continuar?')) {
                                clearLastSpace(uid)
                                setLocalOverride(true)
                                setActive(null)
                                setVersions([])
                            }
                        }}>Volver a datos locales</button>}
                        <button type="button" className="account-advanced-item" onClick={()=>run(async()=>{
                            if (db?.dirty && !window.confirm('Hay cambios pendientes. Se perderán si limpiás los borradores locales. ¿Continuar?')) return
                            if (!db?.dirty && !window.confirm('¿Eliminar los borradores y preferencias de nube de tu cuenta en este navegador?')) return
                            clearAccountDrafts(localStorage, uid)
                            if (db) {
                                setActive(null)
                                setVersions([])
                            }
                            return 'Se eliminaron los borradores de tu cuenta en este navegador.'
                        })}>Limpiar borradores en este equipo</button>
                        <button type="button" className="account-advanced-item" onClick={()=>run(async()=>{
                            if (!window.confirm('Se cerrará la sesión en este navegador y se revocarán tus sesiones activas en otros dispositivos. ¿Continuar?')) return
                            const {error} = await supabase.auth.signOut({scope:'global'})
                            if (error) throw error
                        })}>Cerrar en todos los dispositivos</button>
                    </div>
                </details>
                <div className="account-footer">
                    <button type="button" className="account-signout" onClick={()=>run(async()=>{
                        if (db?.dirty && !window.confirm('Hay cambios pendientes. El borrador quedará en este dispositivo. ¿Cerrar sesión?')) return
                        const {error} = await supabase.auth.signOut({scope:'local'})
                        if (error) throw error
                    })}>
                        <LogOut size={15}/>
                        <span>Cerrar sesión</span>
                    </button>
                </div>
                <p role="status" className="account-status-msg">{busy ? 'Procesando…' : message}</p>
            </fieldset>}
        </div>
    </details>
    if (!authReady) {
        return <div className="shell min-h-dvh grid place-items-center p-6">
            <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">Cargando PresupuestApp…</p>
        </div>
    }
    if (!user && !guestLocal) {
        return <Landing
            authForm={<Login run={run}/>}
            busy={busy}
            message={message}
            authError={authError}
            hasPendingInvite={Boolean(pendingInviteToken)}
            onDismissError={()=>setAuthError('')}
            onTryLocal={()=>setGuestLocal(true)}
        />
    }
    if (user && !db && !localOverride) {
        return <div className="shell min-h-dvh grid place-items-center p-6">
            <div className="panel max-w-md w-full space-y-4 text-center">
                <h2 className="text-xl font-bold">{spaceError ? 'No pudimos abrir tu espacio' : 'Preparando tu espacio personal en la nube…'}</h2>
                <p className="text-sm opacity-80">{spaceError || 'Conectando tus meses y presupuestos a tu cuenta.'}</p>
                {spaceError && <div className="flex flex-wrap justify-center gap-2">
                    <button type="button" className={primary} onClick={()=>{setSpaceError('');setRetryTick(t=>t+1)}}>Reintentar</button>
                    <button type="button" className={button} onClick={()=>setLocalOverride(true)}>Usar modo local temporalmente</button>
                    <button type="button" className={button} onClick={()=>supabase.auth.signOut({scope:'local'})}>Cerrar sesión</button>
                </div>}
            </div>
        </div>
    }
    const showMigrationBanner = Boolean(
        user && db && row?.kind === 'personal' && row.owner_id === uid
        && !Object.keys(db.payload.entries).length && !dismissedMigration && hasLocalPlannerData(localStorage)
    )
    const author = row?.kind === 'family' ? shortAuthorName(user) : ''
    return <>
            {authError && <div role="alert" className="max-w-7xl mx-auto p-3 flex items-center justify-between gap-2">
                <span>{authError}</span>
                <button type="button" className={button} onClick={()=>setAuthError('')}>Cerrar</button>
            </div>}
            {inviteError && <div role="alert" className="max-w-7xl mx-auto p-3 flex items-center justify-between gap-2 bg-red-50 dark:bg-red-950/40 border-b border-red-200 dark:border-red-800 text-sm">
                <span>{inviteError}</span>
                <button type="button" className={button} onClick={()=>setInviteError('')}>Cerrar</button>
            </div>}
            {user && pendingInviteToken && <div role="status" className="max-w-7xl mx-auto p-3 flex flex-wrap items-center justify-between gap-2 bg-emerald-50 dark:bg-emerald-950/50 border-b border-emerald-200 dark:border-emerald-800 text-sm">
                <span>Tenés una invitación pendiente para sumarte a un espacio familiar.</span>
                <div className="flex items-center gap-3">
                    <button type="button" disabled={busy} className={primary} onClick={()=>acceptFamilyInvite({token:pendingInviteToken})}>Aceptar y abrir espacio</button>
                    <button type="button" disabled={busy} className={button} onClick={()=>{clearPendingInvite(sessionStorage);setPendingInviteToken('')}}>Descartar</button>
                </div>
            </div>}
            {visibleIncoming.map(inv => <div key={inv.id} role="status" className="max-w-7xl mx-auto p-3 flex flex-wrap items-center justify-between gap-2 bg-emerald-50 dark:bg-emerald-950/50 border-b border-emerald-200 dark:border-emerald-800 text-sm">
                <span>Te invitaron al espacio familiar <strong>{inv.space_label}</strong>.</span>
                <div className="flex items-center gap-3">
                    <button type="button" disabled={busy} className={primary} onClick={()=>acceptFamilyInvite({id:inv.id})}>Unirme</button>
                    <button type="button" disabled={busy} className={button} onClick={()=>run(async()=>{
                        await api.declineInvite(inv.id)
                        setIncomingInvites(list=>list.filter(x=>x.id!==inv.id))
                        return 'Invitación rechazada.'
                    })}>Rechazar</button>
                </div>
            </div>)}
            {showMigrationBanner && <div role="status" className="max-w-7xl mx-auto p-3 flex flex-wrap items-center justify-between gap-2 bg-emerald-50 dark:bg-emerald-950/50 border-b border-emerald-200 dark:border-emerald-800 text-sm">
                <span>Tenés registros guardados en este navegador. ¿Querés copiarlos a tu cuenta personal?</span>
                <div className="flex items-center gap-3">
                    <button type="button" className={primary} onClick={()=>run(async()=>{
                        db.replace(backup(localStorage))
                        setDismissedMigration(true)
                        return 'Datos locales copiados a tu cuenta.'
                    })}>Copiar a mi cuenta</button>
                    <button type="button" className={button} onClick={()=>setDismissedMigration(true)}>Ahora no</button>
                </div>
            </div>}
            {db && status==='Conflicto' && <div role="alert" className="max-w-7xl mx-auto p-3">
                Hay cambios en otro dispositivo. Descargá una copia antes de elegir qué versión conservar.
                {['remote','local'].map(choice=><button key={choice} className={button} onClick={()=>{
                    if (window.confirm('Se reemplazará la otra versión completa. ¿Continuar?')) db.sync(api,choice)
                }}>{choice==='remote'?'Usar la nube':'Conservar este borrador'}</button>)}
            </div>}
        {children(db || localStorage,current?.key || 'local',account,author)}
    </>
}
