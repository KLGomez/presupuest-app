import {Bell, Mail} from 'lucide-react'
import {useEffect, useState} from 'react'
import {usePlanner} from '../context/PlannerContext'
import {upcoming} from '../utils/sync'
import {formatDate} from '../utils/formatters'
import {api, supabase} from '../utils/supabase'

const DEFAULT_TZ = 'America/Argentina/Buenos_Aires'

function browserTimezone() {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || DEFAULT_TZ
    } catch {
        return DEFAULT_TZ
    }
}

export default function Reminders() {
    const {db,data,setSelectedMonth,setActiveTab} = usePlanner()
    const [now,setNow] = useState(()=>new Date())
    const supported = 'Notification' in window
    const [enabled,setEnabled] = useState(()=>{
        try {return supported && Notification.permission==='granted' && localStorage.getItem('planner_alerts')==='on'}
        catch {return false}
    })
    const [error,setError] = useState('')
    const [userId,setUserId] = useState(null)
    const [emailPrefs,setEmailPrefs] = useState({
        email_due_alerts: false,
        days_before: 1,
        timezone: browserTimezone(),
    })
    const [emailBusy,setEmailBusy] = useState(false)
    const [emailStatus,setEmailStatus] = useState('')
    const [emailError,setEmailError] = useState('')

    useEffect(()=>{
        const tick = ()=>setNow(new Date())
        const timer = setInterval(tick,60000)
        window.addEventListener('focus',tick)
        return ()=>{clearInterval(timer);window.removeEventListener('focus',tick)}
    },[])

    useEffect(()=>{
        let active = true
        supabase.auth.getSession().then(({data: sessionData})=>{
            if (!active) return
            setUserId(sessionData?.session?.user?.id || null)
        }).catch(()=>{})
        const {data: sub} = supabase.auth.onAuthStateChange((_event, session)=>{
            if (!active) return
            const nextUid = session?.user?.id || null
            setUserId(nextUid)
            if (!nextUid) {
                setEmailPrefs({ email_due_alerts: false, days_before: 1, timezone: browserTimezone() })
                setEmailStatus('')
                setEmailError('')
            }
        })
        return ()=>{
            active = false
            sub.subscription.unsubscribe()
        }
    },[])

    useEffect(()=>{
        if (!userId) return
        let active = true
        api.notificationPrefs(userId)
            .then(row=>{
                if (!active || !row) return
                setEmailPrefs({
                    email_due_alerts: Boolean(row.email_due_alerts),
                    days_before: [0, 1, 3].includes(Number(row.days_before)) ? Number(row.days_before) : 1,
                    timezone: row.timezone || browserTimezone(),
                })
            })
            .catch(()=>{/* Migración pendiente o sin conexión: degradación silenciosa */})
        return ()=>{active = false}
    },[userId])

    let bills
    try { bills = upcoming(db,now) } catch { bills = null }
    const count = bills?.length
    const day = now.toDateString()
    useEffect(()=>{
        if (!enabled || !count || localStorage.getItem('planner_alert_day')===day) return
        async function notify() {
            const text = 'Hay vencimientos pendientes para hoy o los próximos tres días.'
            const options = {body:text,tag:'planner-due',icon:'/pwa-192x192.svg'}
            const worker = await navigator.serviceWorker?.getRegistration()
            if (worker?.active) await worker.showNotification('PresupuestApp',options)
            else new Notification('PresupuestApp',options)
            localStorage.setItem('planner_alert_day',day)
        }
        notify().catch(()=>setError('El dispositivo no permitió mostrar la notificación.'))
    },[enabled,count,day,data])

    async function toggle() {
        try {
            if (!enabled && await Notification.requestPermission() !== 'granted') {
                setError('Activá los permisos del navegador para recibir avisos.')
                return
            }
            localStorage.setItem('planner_alerts',enabled?'off':'on')
            setEnabled(!enabled)
            setError('')
        } catch {setError('No se pudo cambiar la preferencia.')}
    }

    async function updateEmailPrefs(patch) {
        if (!userId) return
        const next = {
            ...emailPrefs,
            ...patch,
            timezone: browserTimezone(),
        }
        setEmailBusy(true)
        setEmailError('')
        setEmailStatus('')
        try {
            const saved = await api.saveNotificationPrefs(userId, next)
            setEmailPrefs({
                email_due_alerts: Boolean(saved.email_due_alerts),
                days_before: Number(saved.days_before),
                timezone: saved.timezone || next.timezone,
            })
            setEmailStatus(saved.email_due_alerts ? 'Avisos por correo activados.' : 'Avisos por correo desactivados.')
        } catch {
            setEmailError('No se pudo guardar la preferencia de correo. Verificá tu conexión.')
        } finally {
            setEmailBusy(false)
        }
    }

    async function sendTestEmail() {
        setEmailBusy(true)
        setEmailError('')
        setEmailStatus('')
        try {
            const msg = await api.sendTestDueEmail()
            setEmailStatus(msg)
        } catch (err) {
            setEmailError(err?.message && err.message.length < 140 ? err.message : 'No se pudo enviar el correo de prueba.')
        } finally {
            setEmailBusy(false)
        }
    }

    return <details className="tool-menu">
        <summary aria-label="Avisos de vencimientos"><Bell/>{!!count && <i/>}</summary>
        <div className="tool-body reminders-popover">
            <h3>{bills ? 'Vencimientos próximos · '+count : 'No se pudieron leer los vencimientos'}</h3>
            <p className="reminders-hint">Hoy y los tres días siguientes.</p>
            {!!bills?.length && <div className="reminders-list">
                {bills.map(b=><button type="button" className="reminders-bill" key={b.id} onClick={event=>{
                    event.currentTarget.closest('details').open = false
                    setSelectedMonth(b.date.slice(0,7))
                    setActiveTab('calendar', Number(b.date.slice(-2)))
                }}>{formatDate(b.date)} · {b.service}</button>)}
            </div>}

            <div className="reminders-section">
                <p className="reminders-section-title">
                    <Mail size={14} aria-hidden="true"/>
                    <span>Avisos por correo</span>
                </p>
                {!userId ? (
                    <p className="reminders-hint">Iniciá sesión para recibir avisos de vencimientos por correo.</p>
                ) : (
                    <div className="reminders-email-box">
                        <label className="reminders-toggle">
                            <input
                                type="checkbox"
                                checked={emailPrefs.email_due_alerts}
                                disabled={emailBusy}
                                onChange={e=>updateEmailPrefs({ email_due_alerts: e.target.checked })}
                            />
                            <span>Recibir avisos por correo</span>
                        </label>
                        {emailPrefs.email_due_alerts && (
                            <>
                                <label className="reminders-field">
                                    <span>Cuándo avisar</span>
                                    <select
                                        className="reminders-select"
                                        disabled={emailBusy}
                                        value={emailPrefs.days_before}
                                        onChange={e=>updateEmailPrefs({ days_before: Number(e.target.value) })}
                                    >
                                        <option value={0}>El mismo día del vencimiento</option>
                                        <option value={1}>1 día antes</option>
                                        <option value={3}>3 días antes</option>
                                    </select>
                                </label>
                                <p className="reminders-hint">Resumen diario a las 9:00 h con tus vencimientos pendientes.</p>
                                <button
                                    type="button"
                                    className="reminders-test-btn"
                                    disabled={emailBusy}
                                    onClick={sendTestEmail}
                                >
                                    {emailBusy ? 'Enviando…' : 'Enviar correo de prueba'}
                                </button>
                            </>
                        )}
                        {emailStatus && <p role="status" className="reminders-status">{emailStatus}</p>}
                        {emailError && <p role="alert" className="reminders-error">{emailError}</p>}
                    </div>
                )}
            </div>

            {supported && <div className="reminders-section">
                <button type="button" className="reminders-link-btn" onClick={toggle}>
                    {enabled?'Desactivar':'Activar'} aviso diario en este dispositivo
                </button>
                <p className="reminders-hint">Los avisos del navegador funcionan con la app abierta.</p>
            </div>}
            {error && <p role="alert" className="reminders-error">{error}</p>}
        </div>
    </details>
}
