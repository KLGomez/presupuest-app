import { Bell, CalendarClock, Clock, Mail } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { usePlanner } from '../context/PlannerContext'
import { useFeedback } from '../context/FeedbackContext'
import { upcoming } from '../utils/sync'
import { formatDate } from '../utils/formatters'
import { api } from '../utils/supabase'
import {
    DUE_ALERT_DAY_KEY,
    DUE_DAYS_OPTIONS,
    EXPENSE_ALERT_DAY_KEY,
    EXPENSE_FREQUENCIES,
    WEEKDAYS,
    describeDueWindow,
    formatDueNotificationBody,
    loadReminderPrefs,
    localIsoDate,
    saveReminderPrefs,
    shouldTriggerDueReminder,
    shouldTriggerExpenseReminder,
} from '../utils/reminders'

const DEFAULT_TZ = 'America/Argentina/Buenos_Aires'

function browserTimezone() {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || DEFAULT_TZ
    } catch {
        return DEFAULT_TZ
    }
}

async function deliverBrowserNotification(title, body, tag) {
    if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') {
        return false
    }
    const options = { body, tag, icon: '/pwa-192x192.png' }
    const worker = await navigator.serviceWorker?.getRegistration()
    if (worker?.active) await worker.showNotification(title, options)
    else new Notification(title, options)
    return true
}

export default function Reminders({ userId = null }) {
    const { db, data, setSelectedMonth, setActiveTab } = usePlanner()
    const { toast } = useFeedback()
    const [now, setNow] = useState(() => new Date())
    const supported = typeof window !== 'undefined' && 'Notification' in window
    const [prefs, setPrefs] = useState(() => (
        typeof window !== 'undefined' ? loadReminderPrefs(localStorage) : loadReminderPrefs(null)
    ))
    const [error, setError] = useState('')
    const [emailPrefs, setEmailPrefs] = useState({
        email_due_alerts: false,
        days_before: 1,
        timezone: browserTimezone(),
    })
    const [emailBusy, setEmailBusy] = useState(false)
    const [emailStatus, setEmailStatus] = useState('')
    const [emailError, setEmailError] = useState('')

    useEffect(() => {
        const tick = () => setNow(new Date())
        const timer = setInterval(tick, 60000)
        window.addEventListener('focus', tick)
        return () => { clearInterval(timer); window.removeEventListener('focus', tick) }
    }, [])

    useEffect(() => {
        if (!userId) return
        let active = true
        api.notificationPrefs(userId)
            .then(row => {
                if (!active || !row) return
                setEmailPrefs({
                    email_due_alerts: Boolean(row.email_due_alerts),
                    days_before: [0, 1, 3].includes(Number(row.days_before)) ? Number(row.days_before) : 1,
                    timezone: row.timezone || browserTimezone(),
                })
            })
            .catch(() => { /* Migración pendiente o sin conexión: degradación silenciosa */ })
        return () => { active = false }
    }, [userId])

    const updatePrefs = useCallback((updater) => {
        setPrefs(prev => {
            const next = typeof updater === 'function' ? updater(prev) : updater
            return saveReminderPrefs(localStorage, next)
        })
    }, [])

    const requestPermissionIfNeeded = useCallback(async () => {
        if (!supported) return 'unsupported'
        if (Notification.permission === 'granted') return 'granted'
        if (Notification.permission === 'denied') return 'denied'
        try {
            return await Notification.requestPermission()
        } catch {
            return 'denied'
        }
    }, [supported])

    let bills
    try { bills = upcoming(db, now, prefs.dueReminder.daysBefore) } catch { bills = null }
    const count = bills?.length

    useEffect(() => {
        const today = localIsoDate(now)
        let lastExpense = ''
        let lastDue = ''
        try {
            lastExpense = localStorage.getItem(EXPENSE_ALERT_DAY_KEY) || ''
            lastDue = localStorage.getItem(DUE_ALERT_DAY_KEY) || ''
        } catch { /* Opcional */ }

        if (shouldTriggerExpenseReminder(prefs, now, lastExpense)) {
            const text = 'Cargá tus gastos de hoy para mantener tu presupuesto al día.'
            try { localStorage.setItem(EXPENSE_ALERT_DAY_KEY, today) } catch { /* Opcional */ }
            deliverBrowserNotification('PresupuestApp', text, 'planner-daily-expense')
                .then(sent => {
                    if (!sent) toast(text, { tone: 'info', duration: 6000 })
                })
                .catch(() => toast(text, { tone: 'info', duration: 6000 }))
        }

        if (shouldTriggerDueReminder(prefs, bills, now, lastDue)) {
            const text = formatDueNotificationBody(bills)
            try { localStorage.setItem(DUE_ALERT_DAY_KEY, today) } catch { /* Opcional */ }
            deliverBrowserNotification('PresupuestApp', text, 'planner-due')
                .then(sent => {
                    if (!sent) toast(text, { tone: 'info', duration: 6000 })
                })
                .catch(() => toast(text, { tone: 'info', duration: 6000 }))
        }
    }, [now, prefs, bills, data, toast])

    async function toggleExpenseReminder(checked) {
        setError('')
        if (checked) {
            const perm = await requestPermissionIfNeeded()
            if (perm === 'denied') {
                setError('El navegador bloqueó las notificaciones; te mostraremos un aviso dentro de la app.')
            }
        }
        updatePrefs(prev => ({
            ...prev,
            expenseReminder: {
                ...prev.expenseReminder,
                enabled: checked,
                anchorDate: prev.expenseReminder.anchorDate || localIsoDate(new Date()),
            },
        }))
    }

    async function toggleDueReminder(checked) {
        setError('')
        if (checked) {
            const perm = await requestPermissionIfNeeded()
            if (perm === 'denied') {
                setError('El navegador bloqueó las notificaciones; te mostraremos un aviso dentro de la app.')
            }
        }
        updatePrefs(prev => ({
            ...prev,
            dueReminder: {
                ...prev.dueReminder,
                enabled: checked,
            },
        }))
    }

    function toggleCustomDay(dayId) {
        updatePrefs(prev => {
            const current = prev.expenseReminder.days
            const exists = current.includes(dayId)
            if (exists && current.length <= 1) return prev
            const nextDays = exists ? current.filter(d => d !== dayId) : [...current, dayId]
            return {
                ...prev,
                expenseReminder: { ...prev.expenseReminder, days: nextDays },
            }
        })
    }

    async function testExpenseReminder() {
        const text = 'Recordatorio de prueba: cargá tus gastos de hoy para mantener tu presupuesto al día.'
        try {
            const sent = await deliverBrowserNotification('PresupuestApp', text, 'planner-daily-expense-test')
            toast(sent ? 'Notificación de prueba enviada.' : text, { tone: sent ? 'success' : 'info', duration: 5000 })
        } catch {
            toast(text, { tone: 'info', duration: 5000 })
        }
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

    const exp = prefs.expenseReminder
    const due = prefs.dueReminder

    return <details className="tool-menu">
        <summary aria-label="Avisos de vencimientos"><Bell />{!!count && <i />}</summary>
        <div className="tool-body reminders-popover">
            <h3>{bills ? 'Vencimientos próximos · ' + count : 'No se pudieron leer los vencimientos'}</h3>
            <p className="reminders-hint">{describeDueWindow(due.daysBefore)}</p>
            {!!bills?.length && <div className="reminders-list">
                {bills.map(b => <button type="button" className="reminders-bill" key={b.id} onClick={event => {
                    event.currentTarget.closest('details').open = false
                    setSelectedMonth(b.date.slice(0, 7))
                    setActiveTab('calendar', Number(b.date.slice(-2)))
                }}>{formatDate(b.date)} · {b.service}</button>)}
            </div>}

            <div className="reminders-section">
                <p className="reminders-section-title">
                    <Clock size={14} aria-hidden="true" />
                    <span>Recordatorio de gastos</span>
                </p>
                <label className="reminders-toggle">
                    <input
                        type="checkbox"
                        checked={exp.enabled}
                        onChange={e => toggleExpenseReminder(e.target.checked)}
                    />
                    <span>«Cargá tus gastos de hoy»</span>
                </label>
                {exp.enabled && (
                    <div className="reminders-subbox">
                        <div className="reminders-time-row">
                            <label className="reminders-field">
                                <span>Hora</span>
                                <input
                                    type="time"
                                    aria-label="Hora del recordatorio de gastos"
                                    className="reminders-select"
                                    value={exp.time}
                                    onChange={e => updatePrefs(prev => ({
                                        ...prev,
                                        expenseReminder: { ...prev.expenseReminder, time: e.target.value || '20:00' },
                                    }))}
                                />
                            </label>
                            <label className="reminders-field">
                                <span>Frecuencia</span>
                                <select
                                    aria-label="Frecuencia del recordatorio de gastos"
                                    className="reminders-select"
                                    value={exp.frequency}
                                    onChange={e => updatePrefs(prev => ({
                                        ...prev,
                                        expenseReminder: {
                                            ...prev.expenseReminder,
                                            frequency: e.target.value,
                                            anchorDate: e.target.value === 'every_2_days' ? localIsoDate(new Date()) : prev.expenseReminder.anchorDate,
                                        },
                                    }))}
                                >
                                    {EXPENSE_FREQUENCIES.map(freq => (
                                        <option key={freq.id} value={freq.id}>{freq.label}</option>
                                    ))}
                                </select>
                            </label>
                        </div>
                        {exp.frequency === 'weekly' && (
                            <label className="reminders-field">
                                <span>Día de la semana</span>
                                <select
                                    aria-label="Día del recordatorio semanal"
                                    className="reminders-select"
                                    value={exp.days[0] ?? 1}
                                    onChange={e => updatePrefs(prev => ({
                                        ...prev,
                                        expenseReminder: { ...prev.expenseReminder, days: [Number(e.target.value)] },
                                    }))}
                                >
                                    {WEEKDAYS.map(day => (
                                        <option key={day.id} value={day.id}>{day.label}</option>
                                    ))}
                                </select>
                            </label>
                        )}
                        {exp.frequency === 'custom' && (
                            <div className="reminders-field">
                                <span>Días activos</span>
                                <div className="reminders-days-grid" role="group" aria-label="Días personalizados del recordatorio">
                                    {WEEKDAYS.map(day => {
                                        const active = exp.days.includes(day.id)
                                        return (
                                            <button
                                                key={day.id}
                                                type="button"
                                                aria-pressed={active}
                                                aria-label={day.label}
                                                className="reminders-day-chip"
                                                onClick={() => toggleCustomDay(day.id)}
                                            >
                                                {day.short}
                                            </button>
                                        )
                                    })}
                                </div>
                            </div>
                        )}
                        <button type="button" className="reminders-secondary-btn" onClick={testExpenseReminder}>
                            Probar aviso ahora
                        </button>
                    </div>
                )}
            </div>

            <div className="reminders-section">
                <p className="reminders-section-title">
                    <CalendarClock size={14} aria-hidden="true" />
                    <span>Aviso de vencimientos</span>
                </p>
                <label className="reminders-toggle">
                    <input
                        type="checkbox"
                        checked={due.enabled}
                        onChange={e => toggleDueReminder(e.target.checked)}
                    />
                    <span>Avisar en este dispositivo</span>
                </label>
                <div className="reminders-time-row">
                    <label className="reminders-field">
                        <span>Cuándo avisar</span>
                        <select
                            aria-label="Anticipación de vencimientos"
                            className="reminders-select"
                            value={due.daysBefore}
                            onChange={e => updatePrefs(prev => ({
                                ...prev,
                                dueReminder: { ...prev.dueReminder, daysBefore: Number(e.target.value) },
                            }))}
                        >
                            {DUE_DAYS_OPTIONS.map(days => (
                                <option key={days} value={days}>
                                    {days === 0 ? 'El mismo día' : days === 1 ? '1 día antes' : `${days} días antes`}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label className="reminders-field">
                        <span>Hora</span>
                        <input
                            type="time"
                            aria-label="Hora del aviso de vencimientos"
                            className="reminders-select"
                            value={due.time}
                            onChange={e => updatePrefs(prev => ({
                                ...prev,
                                dueReminder: { ...prev.dueReminder, time: e.target.value || '09:00' },
                            }))}
                        />
                    </label>
                </div>
                <p className="reminders-hint">Los avisos del navegador funcionan con la app abierta.</p>
            </div>

            <div className="reminders-section">
                <p className="reminders-section-title">
                    <Mail size={14} aria-hidden="true" />
                    <span>Avisos por correo</span>
                </p>
                {!userId ? (
                    <p className="reminders-hint">Iniciá sesión para recibir avisos por correo incluso con la app cerrada.</p>
                ) : (
                    <div className="reminders-email-box">
                        <label className="reminders-toggle">
                            <input
                                type="checkbox"
                                checked={emailPrefs.email_due_alerts}
                                disabled={emailBusy}
                                onChange={e => updateEmailPrefs({ email_due_alerts: e.target.checked })}
                            />
                            <span>Recibir avisos por correo</span>
                        </label>
                        {emailPrefs.email_due_alerts && (
                            <>
                                <label className="reminders-field">
                                    <span>Cuándo avisar por correo</span>
                                    <select
                                        className="reminders-select"
                                        disabled={emailBusy}
                                        value={emailPrefs.days_before}
                                        onChange={e => updateEmailPrefs({ days_before: Number(e.target.value) })}
                                    >
                                        <option value={0}>El mismo día del vencimiento</option>
                                        <option value={1}>1 día antes</option>
                                        <option value={3}>3 días antes</option>
                                    </select>
                                </label>
                                <p className="reminders-hint">Resumen diario a las 9:00 h (llega aunque la app esté cerrada).</p>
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

            {error && <p role="alert" className="reminders-error">{error}</p>}
        </div>
    </details>
}
