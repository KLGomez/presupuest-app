import { Check, ChevronDown, Download, Home, LogOut, Plus, UserRound, Users } from 'lucide-react'
import { useEffect, useState, useRef } from 'react'
import Landing from './Landing'
import AuthLoginForm from './account/AuthLoginForm'
import FamilyPeople from './account/FamilyPeople'
import AccountBanners from './account/AccountBanners'
import { api, supabase } from '../utils/supabase'
import {
    clearPendingInvite,
    friendlyUserName,
    hasLocalPlannerData,
    readInviteTokenFromUrl,
    readOAuthCallbackError,
    readPendingInvite,
    resolveDefaultSpace,
    savePendingInvite,
    shortAuthorName,
    spaceDisplayLabel,
    userInitials,
} from '../utils/auth'
import { clearAccountDrafts, spaceStore } from '../utils/sync'
import { backup } from '../utils/planner'
import { useFeedback } from '../context/FeedbackContext'
import { usePwaInstall } from '../context/PwaInstallContext'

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

export default function Account({ children }) {
    const { confirm } = useFeedback()
    const { isInstalled, openInstallModal } = usePwaInstall()
    const generation = useRef(0)
    const autoOpenedUid = useRef(null)
    const [authReady,setAuthReady] = useState(false)
    const [user,setUser] = useState(null)
    const [spaces,setSpaces] = useState([])
    const [active,setActive] = useState(null)
    const [status,setStatus] = useState('')
    const [statusCode,setStatusCode] = useState('connecting')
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
                setStatusCode('connecting')
                if (store.recoveredCorruptDraft) {
                    setMessage('Se descartó un borrador local dañado y se cargó la última versión de la nube.')
                }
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
        const unsubscribe = db.subscribe((value, _refresh, code)=>{
            setStatus(value)
            if (code) setStatusCode(code)
            if (value === 'Sin acceso' || code === 'no_access') {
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
            setStatusCode('connecting')
            setMessage(store.recoveredCorruptDraft
                ? 'Se descartó un borrador local dañado y se cargó la última versión de la nube.'
                : 'Te uniste al espacio familiar.')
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
            setStatusCode('connecting')
            if (store.recoveredCorruptDraft) {
                return 'Se descartó un borrador local dañado y se cargó la última versión de la nube.'
            }
        })
    }
    const visibleIncoming = user ? incomingInvites.filter(inv => !spaces.some(s => s.id === inv.space_id)) : []
    const badge = db ? (row?.kind === 'family' ? 'Familia' : 'Personal') : (user ? 'Local' : '')
    const currentName = friendlyUserName(user)
    const initials = userInitials(user)
    const activeSpaceLabel = db ? spaceDisplayLabel(row, uid, spaces) : 'Datos locales'
    const isSynced = statusCode === 'synced'
    const needsSync = Boolean(db && (statusCode === 'pending' || statusCode === 'error'))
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
                    <AuthLoginForm run={run}/>
                    {!isInstalled && (
                        <button
                            type="button"
                            className="account-install-btn mt-2"
                            onClick={event => {
                                const menu = event.currentTarget.closest('details')
                                if (menu) menu.open = false
                                openInstallModal()
                            }}
                        >
                            <Download size={15} aria-hidden="true"/>
                            <span>Instalar aplicación</span>
                        </button>
                    )}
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
                    confirm={confirm}
                    onLeave={async()=>{
                        clearLastSpace(uid)
                        autoOpenedUid.current = null
                        setActive(null)
                        setVersions([])
                        await reload()
                    }}
                />}
                {!!visibleIncoming.length && <div className="account-section">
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
                {!isInstalled && (
                    <div className="account-section">
                        <p className="account-section-title">Aplicación</p>
                        <button
                            type="button"
                            className="account-install-btn"
                            onClick={event => {
                                const menu = event.currentTarget.closest('details')
                                if (menu) menu.open = false
                                openInstallModal()
                            }}
                        >
                            <Download size={15} aria-hidden="true"/>
                            <span>Instalar aplicación</span>
                        </button>
                    </div>
                )}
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
                                const ok = await confirm({
                                    title: 'Restaurar versión',
                                    message: '¿Reemplazar todo el espacio con esta versión?',
                                    confirmLabel: 'Restaurar',
                                    tone: 'danger',
                                })
                                if (ok) db.replace(copy)
                            })}>Restaurar versión {v.revision} · {new Date(v.saved_at).toLocaleString('es-AR')}</button>)}
                        </div>}
                        {canOfferLocalCopy && <button type="button" className="account-advanced-item" onClick={()=>run(async()=>{
                            const copy = backup(localStorage)
                            if (!Object.keys(copy.entries).length) return 'No hay registros locales.'
                            const ok = await confirm({
                                title: 'Copiar datos locales',
                                message: '¿Copiar todos los meses, categorías y tarjetas locales a tu espacio personal? El original quedará en este navegador.',
                                confirmLabel: 'Copiar a la nube',
                            })
                            if (ok) db.replace(copy)
                        })}>Copiar datos locales a la nube</button>}
                        {db && <button type="button" className="account-advanced-item" onClick={()=>db.sync(api)}>Sincronizar ahora</button>}
                        <button type="button" className="account-advanced-item" onClick={()=>run(reload)}>Actualizar espacios</button>
                        {db && <button type="button" className="account-advanced-item" onClick={async()=>{
                            if (db.dirty) {
                                const ok = await confirm({
                                    title: 'Volver a datos locales',
                                    message: 'Los cambios pendientes se enviarán al volver a abrir el espacio. ¿Continuar?',
                                    confirmLabel: 'Continuar',
                                })
                                if (!ok) return
                            }
                            clearLastSpace(uid)
                            setLocalOverride(true)
                            setActive(null)
                            setVersions([])
                        }}>Volver a datos locales</button>}
                        <button type="button" className="account-advanced-item" onClick={()=>run(async()=>{
                            const ok = await confirm({
                                title: 'Limpiar borradores',
                                message: db?.dirty
                                    ? 'Hay cambios pendientes. Se perderán si limpiás los borradores locales. ¿Continuar?'
                                    : '¿Eliminar los borradores y preferencias de nube de tu cuenta en este navegador?',
                                confirmLabel: 'Limpiar',
                                tone: 'danger',
                            })
                            if (!ok) return
                            clearAccountDrafts(localStorage, uid)
                            if (db) {
                                autoOpenedUid.current = null
                                setActive(null)
                                setVersions([])
                                setSpaceError('')
                                setStatusCode('connecting')
                                setRetryTick(t=>t+1)
                            }
                            return 'Se eliminaron los borradores de tu cuenta en este navegador.'
                        })}>Limpiar borradores en este equipo</button>
                        <button type="button" className="account-advanced-item" onClick={()=>run(async()=>{
                            const ok = await confirm({
                                title: 'Cerrar todas las sesiones',
                                message: 'Se cerrará la sesión en este navegador y se revocarán tus sesiones activas en otros dispositivos. ¿Continuar?',
                                confirmLabel: 'Cerrar en todos',
                                tone: 'danger',
                            })
                            if (!ok) return
                            const {error} = await supabase.auth.signOut({scope:'global'})
                            if (error) throw error
                        })}>Cerrar en todos los dispositivos</button>
                    </div>
                </details>
                <div className="account-footer">
                    <button type="button" className="account-signout" onClick={()=>run(async()=>{
                        if (db?.dirty) {
                            const ok = await confirm({
                                title: 'Cerrar sesión',
                                message: 'Hay cambios pendientes. El borrador quedará en este dispositivo. ¿Cerrar sesión?',
                                confirmLabel: 'Cerrar sesión',
                                tone: 'danger',
                            })
                            if (!ok) return
                        }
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
            authForm={<AuthLoginForm run={run}/>}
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
        <AccountBanners
            authError={authError}
            onDismissAuthError={()=>setAuthError('')}
            inviteError={inviteError}
            onDismissInviteError={()=>setInviteError('')}
            user={user}
            pendingInviteToken={pendingInviteToken}
            busy={busy}
            onAcceptInvite={acceptFamilyInvite}
            onDiscardPendingInvite={()=>{clearPendingInvite(sessionStorage);setPendingInviteToken('')}}
            visibleIncoming={visibleIncoming}
            run={run}
            onDeclineInvite={id=>setIncomingInvites(list=>list.filter(x=>x.id!==id))}
            showMigrationBanner={showMigrationBanner}
            db={db}
            onDismissMigration={()=>setDismissedMigration(true)}
            status={status}
            confirm={confirm}
        />
        {children(db || localStorage,current?.key || 'local',account,author,uid || null)}
    </>
}
