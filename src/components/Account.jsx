import {UserRound} from 'lucide-react'
import {useEffect, useState, useRef} from 'react'
import {api,supabase} from '../utils/supabase'
import {clearAccountDrafts,spaceStore} from '../utils/sync'
import {backup} from '../utils/planner'

const button = 'text-indigo-700 dark:text-indigo-300 underline py-2 px-1 font-semibold'
const primary = 'bg-indigo-600 text-white rounded-xl px-4 py-2 font-semibold'
const label = row => row.kind === 'personal' ? 'Personal' : 'Familia · ' + row.id.slice(0,8)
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

function Login({run}) {
    return <form className="flex flex-wrap gap-2" onSubmit={event=>{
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
}

function Owner({row,db,run,reload}) {
    const [versions,setVersions] = useState([])
    function changeMembers(members) {
        run(async()=>{
            if (db.dirty || !await api.update(row.id,db.revision,{members})) return 'Sincronizá y volvé a abrir el espacio antes de cambiar integrantes.'
            await reload()
            await db.sync(api)
            return 'Integrantes actualizados.'
        })
    }
    return <div className="space-y-2">
        {row.kind === 'family' && <>
            <p>Pedile al familiar su ID de cuenta. Podrá leer y editar todo este espacio.</p>
            <form className="flex gap-2 flex-wrap" onSubmit={event=>{
                event.preventDefault()
                const id = new FormData(event.currentTarget).get('member').trim().toLowerCase()
                if (id !== row.owner_id && !row.members.includes(id) && window.confirm('¿Dar acceso de lectura y edición a ' + id + '?')) changeMembers([...row.members,id])
            }}>
                <input required className="planner-input grow" name="member" aria-label="ID del familiar" placeholder="ID del familiar" pattern="[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}"/>
                <button className={primary}>Agregar integrante</button>
            </form>
            {row.members.map(id=><p className="break-all" key={id}>{id} <button className={button} onClick={()=>{
                if (window.confirm('¿Revocar el acceso de este integrante?')) changeMembers(row.members.filter(x=>x!==id))
            }}>Quitar</button></p>)}
        </>}
        {row.kind === 'personal' && <button className={button} onClick={()=>run(async()=>{
            const copy = backup(localStorage)
            if (!Object.keys(copy.entries).length) return 'No hay registros locales.'
            if (Object.keys(db.payload.entries).length) return 'Para evitar sobrescrituras, la migración inicial requiere un espacio vacío.'
            if (window.confirm('¿Copiar todos los meses, categorías y tarjetas locales a tu espacio personal? El original quedará en este navegador.')) db.replace(copy)
        })}>Copiar mis datos locales a la nube</button>}
        <button className={button} onClick={()=>run(async()=>{
            const history = await api.versions(row.id)
            setVersions(history)
            if (!history.length) return 'Todavía no hay copias automáticas.'
        })}>Ver copias automáticas</button>
        {!!versions.length && <div className="max-h-40 overflow-auto">
            {versions.map(v=><button className={button+' block'} key={v.revision} onClick={()=>run(async()=>{
                const copy = await api.version(row.id,v.revision)
                if (db.dirty) return 'Sincronizá los cambios antes de restaurar.'
                if (window.confirm('¿Reemplazar todo el espacio con esta versión?')) db.replace(copy)
            })}>Restaurar versión {v.revision} · {new Date(v.saved_at).toLocaleString('es-AR')}</button>)}
        </div>}
    </div>
}

export default function Account({children}) {
    const generation = useRef(0)
    const autoOpenedUid = useRef(null)
    const [user,setUser] = useState(null)
    const [spaces,setSpaces] = useState([])
    const [active,setActive] = useState(null)
    const [status,setStatus] = useState('')
    const [message,setMessage] = useState('')
    const [busy,setBusy] = useState(false)
    const [recovering,setRecovering] = useState(false)
    const uid = user?.id
    const current = active?.uid === uid ? active : null
    const db = current?.db
    const row = spaces.find(s=>s.id === current?.id)
    async function run(task) {
        setBusy(true)
        setMessage('')
        try { setMessage(await task() || '') }
        catch { setMessage('No se pudo completar la operación. Revisá la conexión, los permisos y el almacenamiento.') }
        finally { setBusy(false) }
    }
    useEffect(()=>{
        const {data} = supabase.auth.onAuthStateChange((event,session)=>{
            setUser(session?.user || null)
            if (event === 'PASSWORD_RECOVERY') setRecovering(true)
            if (!session) {
                autoOpenedUid.current = null
                setActive(null)
                setSpaces([])
                setRecovering(false)
            }
        })
        return ()=>data.subscription.unsubscribe()
    },[])
    useEffect(()=>{
        if (!uid) return
        let valid = true
        api.list().then(async list=>{
            if (!valid) return
            setSpaces(list)
            if (autoOpenedUid.current === uid) return
            autoOpenedUid.current = uid
            const savedId = readLastSpace(uid)
            if (!savedId || !list.some(s=>s.id === savedId)) return
            try {
                const full = await api.read(savedId)
                if (!valid || !full) return
                const store = spaceStore(localStorage,uid,full)
                setActive({uid,id:full.id,db:store,key:++generation.current})
                setStatus('Conectando…')
            } catch {
                if (valid) setMessage('No se pudo reabrir tu último espacio. Elegilo manualmente.')
            }
        }).catch(()=>{if (valid) setMessage('No se pudo cargar la lista de espacios.')})
        return ()=>{valid=false}
    },[uid])
    useEffect(()=>{
        if (!db) return
        let timer
        const sync = ()=>db.sync(api)
        const unsubscribe = db.subscribe(value=>{
            setStatus(value)
            if (value === 'Sin acceso') {
                clearLastSpace(uid)
                setActive(null)
                setSpaces([])
                setMessage('El espacio ya no está disponible.')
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
    async function reload(){setSpaces(await api.list())}
    function open(space) {
        run(async()=>{
            if (db?.dirty) return 'Sincronizá los cambios pendientes primero.'
            const full = typeof space === 'string' ? await api.create(space) : await api.read(space.id)
            if (!full) return 'Espacio no disponible.'
            const store = spaceStore(localStorage,uid,full)
            writeLastSpace(uid,full.id)
            await reload()
            setActive({uid,id:full.id,db:store,key:++generation.current})
            setStatus('Conectando…')
        })
    }
    const badge = db ? (row?.kind === 'family' ? 'Familia' : 'Personal') : (user ? 'Local' : '')
    const account = <details className="tool-menu account">
        <summary aria-label="Cuenta y espacios" title={status || 'Cuenta y espacios'}>
            <UserRound/>{badge && <span className="account-badge">{badge}</span>}{db && <i className={status==='Sincronizado'?'ok':''}/>}
        </summary>
        <div className="tool-body">
            <h3>{user ? 'Cuenta y espacios' : 'Ingresar a la nube'}</h3>
            <p>{db ? (row ? label(row) : 'Nube') + ' · ' + status : 'Los datos actuales están en este dispositivo.'}</p>
                <fieldset disabled={busy} className="space-y-2 py-3 min-w-0">
                    {!user ? <Login run={run}/> : <>
                        {recovering && <form className="flex flex-wrap gap-2 pb-2" onSubmit={event=>{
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
                        <p className="break-all">
                            {user.email} · Mi ID de cuenta · {uid}{' '}
                            <button type="button" className={button} onClick={()=>run(async()=>{
                                if (!navigator.clipboard?.writeText) return 'Tu navegador no permite copiar automáticamente.'
                                await navigator.clipboard.writeText(uid)
                                return 'ID de cuenta copiado.'
                            })}>Copiar ID</button>
                        </p>
                        <p>Elegí un espacio. Los datos locales solo se copian si lo pedís.</p>
                        <div className="flex flex-wrap gap-2">
                            <button className={button} onClick={()=>run(reload)}>Actualizar lista</button>
                            {spaces.map(s=><button key={s.id} className={primary} onClick={()=>open(s)}>{label(s)} {s.owner_id!==uid && '(compartido)'}</button>)}
                            {['personal','family'].filter(kind=>!spaces.some(s=>s.owner_id===uid && s.kind===kind)).map(kind=>
                                <button key={kind} className={primary} onClick={()=>open(kind)}>Crear espacio {kind==='personal'?'personal':'familiar'}</button>)}
                            {db && <button className={button} onClick={()=>db.sync(api)}>Sincronizar ahora</button>}
                            {db && <button className={button} onClick={()=>{
                                if (!db.dirty || window.confirm('Los cambios pendientes se enviarán al volver a abrir el espacio. ¿Continuar?')) {
                                    clearLastSpace(uid)
                                    setActive(null)
                                }
                            }}>Volver a datos locales</button>}
                            {row?.kind==='family' && row.owner_id!==uid && db && <button className={button} onClick={()=>run(async()=>{
                                if (!window.confirm('¿Dejar de participar en este espacio familiar? Podrás volver solo si el titular te invita de nuevo.')) return
                                await api.leave(row.id)
                                clearLastSpace(uid)
                                setActive(null)
                                await reload()
                                return 'Saliste del espacio familiar.'
                            })}>Salir de este espacio</button>}
                            <button className={button} onClick={()=>run(async()=>{
                                if (db?.dirty && !window.confirm('Hay cambios pendientes. Se perderán si limpiás los borradores locales. ¿Continuar?')) return
                                if (!db?.dirty && !window.confirm('¿Eliminar los borradores y preferencias de nube de tu cuenta en este navegador?')) return
                                clearAccountDrafts(localStorage, uid)
                                if (db) setActive(null)
                                return 'Se eliminaron los borradores de tu cuenta en este navegador.'
                            })}>Limpiar borradores en este equipo</button>
                            <button className={button} onClick={()=>run(async()=>{
                                if (db?.dirty && !window.confirm('Hay cambios pendientes. El borrador quedará en este dispositivo. ¿Cerrar sesión?')) return
                                const {error} = await supabase.auth.signOut({scope:'local'})
                                if (error) throw error
                            })}>Cerrar sesión</button>
                            <button className={button} onClick={()=>run(async()=>{
                                if (!window.confirm('Se cerrará la sesión en este navegador y se revocarán tus sesiones activas en otros dispositivos. ¿Continuar?')) return
                                const {error} = await supabase.auth.signOut({scope:'global'})
                                if (error) throw error
                            })}>Cerrar en todos los dispositivos</button>
                        </div>
                        {row?.owner_id===uid && db && <Owner key={row.id} row={row} db={db} run={run} reload={reload}/>}
                    </>}
                </fieldset>
                <p role="status">{busy ? 'Procesando…' : message}</p>
        </div>
    </details>
    return <>
            {db && status==='Conflicto' && <div role="alert" className="max-w-7xl mx-auto p-3">
                Hay cambios en otro dispositivo. Descargá una copia antes de elegir qué versión conservar.
                {['remote','local'].map(choice=><button key={choice} className={button} onClick={()=>{
                    if (window.confirm('Se reemplazará la otra versión completa. ¿Continuar?')) db.sync(api,choice)
                }}>{choice==='remote'?'Usar la nube':'Conservar este borrador'}</button>)}
            </div>}
        {children(db || localStorage,current?.key || 'local',account)}
    </>
}
