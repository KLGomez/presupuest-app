import {Bell} from 'lucide-react'
import {useEffect, useState} from 'react'
import {usePlanner} from '../context/PlannerContext'
import {upcoming} from '../utils/sync'
import {formatDate} from '../utils/formatters'

export default function Reminders() {
    const {db,data,setSelectedMonth,setActiveTab} = usePlanner()
    const [now,setNow] = useState(()=>new Date())
    const supported = 'Notification' in window
    const [enabled,setEnabled] = useState(()=>{
        try {return supported && Notification.permission==='granted' && localStorage.getItem('planner_alerts')==='on'}
        catch {return false}
    })
    const [error,setError] = useState('')
    useEffect(()=>{
        const tick = ()=>setNow(new Date())
        const timer = setInterval(tick,60000)
        window.addEventListener('focus',tick)
        return ()=>{clearInterval(timer);window.removeEventListener('focus',tick)}
    },[])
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
    return <details className="tool-menu">
        <summary aria-label="Avisos de vencimientos"><Bell/>{!!count && <i/>}</summary>
        <div className="tool-body">
        <h3>{bills ? 'Vencimientos próximos · '+count : 'No se pudieron leer los vencimientos'}</h3>
        <p className="mt-2">Hoy y los tres días siguientes. Los avisos funcionan con la app abierta.</p>
        {bills?.map(b=><button className="block underline py-2" key={b.id} onClick={event=>{
            event.currentTarget.closest("details").open = false
            setSelectedMonth(b.date.slice(0,7))
            setActiveTab('calendar', Number(b.date.slice(-2)))
        }}>{formatDate(b.date)} · {b.service}</button>)}
        {supported && <button className="py-2 font-semibold underline" onClick={toggle}>{enabled?'Desactivar':'Activar'} aviso diario en este dispositivo</button>}
        {error && <p role="alert">{error}</p>}
        </div>
    </details>
}
