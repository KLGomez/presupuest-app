export const REMINDER_PREFS_KEY = 'planner_reminder_prefs'
export const EXPENSE_ALERT_DAY_KEY = 'planner_expense_alert_day'
export const DUE_ALERT_DAY_KEY = 'planner_alert_day'

export const DUE_DAYS_OPTIONS = [0, 1, 2, 3, 5, 7]

export const EXPENSE_FREQUENCIES = [
    { id: 'daily', label: 'Todos los días' },
    { id: 'weekdays', label: 'Lunes a viernes' },
    { id: 'every_2_days', label: 'Cada 2 días' },
    { id: 'weekly', label: 'Una vez por semana' },
    { id: 'custom', label: 'Días personalizados' },
]

// Orden semanal lunes -> domingo usando valores JS getDay() (0=Dom..6=Sáb)
export const WEEKDAYS = [
    { id: 1, short: 'Lu', label: 'Lunes' },
    { id: 2, short: 'Ma', label: 'Martes' },
    { id: 3, short: 'Mi', label: 'Miércoles' },
    { id: 4, short: 'Ju', label: 'Jueves' },
    { id: 5, short: 'Vi', label: 'Viernes' },
    { id: 6, short: 'Sá', label: 'Sábado' },
    { id: 0, short: 'Do', label: 'Domingo' },
]

export const DEFAULT_REMINDER_PREFS = {
    expenseReminder: {
        enabled: false,
        time: '20:00',
        frequency: 'daily',
        days: [1, 2, 3, 4, 5],
        anchorDate: '',
    },
    dueReminder: {
        enabled: false,
        daysBefore: 3,
        time: '09:00',
    },
}

const VALID_FREQUENCIES = new Set(EXPENSE_FREQUENCIES.map(f => f.id))
const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

export function localIsoDate(now = new Date()) {
    return [
        now.getFullYear(),
        String(now.getMonth() + 1).padStart(2, '0'),
        String(now.getDate()).padStart(2, '0'),
    ].join('-')
}

export function parseTimeMinutes(hhmm) {
    if (typeof hhmm !== 'string') return null
    const match = TIME_PATTERN.exec(hhmm.trim())
    if (!match) return null
    return Number(match[1]) * 60 + Number(match[2])
}

function normalizeDays(days, fallback = [1, 2, 3, 4, 5]) {
    if (!Array.isArray(days)) return [...fallback]
    const clean = [...new Set(days.map(Number).filter(d => Number.isInteger(d) && d >= 0 && d <= 6))]
    return clean.length ? clean : [...fallback]
}

function normalizePrefs(raw, now = new Date()) {
    const expRaw = raw?.expenseReminder || {}
    const dueRaw = raw?.dueReminder || {}
    const frequency = VALID_FREQUENCIES.has(expRaw.frequency) ? expRaw.frequency : DEFAULT_REMINDER_PREFS.expenseReminder.frequency
    const time = parseTimeMinutes(expRaw.time) !== null ? expRaw.time.trim() : DEFAULT_REMINDER_PREFS.expenseReminder.time
    const anchorDate = typeof expRaw.anchorDate === 'string' && ISO_DATE_PATTERN.test(expRaw.anchorDate)
        ? expRaw.anchorDate
        : localIsoDate(now)
    const days = normalizeDays(expRaw.days, DEFAULT_REMINDER_PREFS.expenseReminder.days)

    const dueDays = DUE_DAYS_OPTIONS.includes(Number(dueRaw.daysBefore))
        ? Number(dueRaw.daysBefore)
        : DEFAULT_REMINDER_PREFS.dueReminder.daysBefore
    const dueTime = parseTimeMinutes(dueRaw.time) !== null ? dueRaw.time.trim() : DEFAULT_REMINDER_PREFS.dueReminder.time

    return {
        expenseReminder: {
            enabled: Boolean(expRaw.enabled),
            time,
            frequency,
            days,
            anchorDate,
        },
        dueReminder: {
            enabled: Boolean(dueRaw.enabled),
            daysBefore: dueDays,
            time: dueTime,
        },
    }
}

export function loadReminderPrefs(storage, now = new Date()) {
    try {
        const saved = storage?.getItem(REMINDER_PREFS_KEY)
        if (saved) {
            return normalizePrefs(JSON.parse(saved), now)
        }
        const legacyEnabled = storage?.getItem('planner_alerts') === 'on'
        return normalizePrefs({
            ...DEFAULT_REMINDER_PREFS,
            dueReminder: { ...DEFAULT_REMINDER_PREFS.dueReminder, enabled: legacyEnabled },
        }, now)
    } catch {
        return normalizePrefs(DEFAULT_REMINDER_PREFS, now)
    }
}

export function saveReminderPrefs(storage, prefs, now = new Date()) {
    const normalized = normalizePrefs(prefs, now)
    try {
        storage?.setItem(REMINDER_PREFS_KEY, JSON.stringify(normalized))
        storage?.setItem('planner_alerts', normalized.dueReminder.enabled ? 'on' : 'off')
    } catch { /* Almacenamiento opcional */ }
    return normalized
}

function localDayNumber(date) {
    return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000)
}

function parseLocalDate(iso) {
    const match = ISO_DATE_PATTERN.exec(String(iso || ''))
    if (!match) return null
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
}

export function isScheduledDay(expenseReminder, now = new Date()) {
    const freq = expenseReminder?.frequency || 'daily'
    const day = now.getDay()
    if (freq === 'daily') return true
    if (freq === 'weekdays') return day >= 1 && day <= 5
    if (freq === 'every_2_days') {
        const anchor = parseLocalDate(expenseReminder?.anchorDate) || now
        const diffDays = Math.abs(localDayNumber(now) - localDayNumber(anchor))
        return diffDays % 2 === 0
    }
    const days = normalizeDays(expenseReminder?.days, [1])
    if (freq === 'weekly') return day === days[0]
    if (freq === 'custom') return days.includes(day)
    return true
}

export function shouldTriggerExpenseReminder(prefs, now = new Date(), lastSentDate = '') {
    const exp = prefs?.expenseReminder
    if (!exp?.enabled) return false
    const today = localIsoDate(now)
    if (lastSentDate === today) return false
    if (!isScheduledDay(exp, now)) return false
    const targetMinutes = parseTimeMinutes(exp.time)
    if (targetMinutes === null) return false
    const currentMinutes = now.getHours() * 60 + now.getMinutes()
    return currentMinutes >= targetMinutes
}

export function shouldTriggerDueReminder(prefs, bills, now = new Date(), lastSentDate = '') {
    const due = prefs?.dueReminder
    if (!due?.enabled || !Array.isArray(bills) || !bills.length) return false
    const today = localIsoDate(now)
    if (lastSentDate === today) return false
    const targetMinutes = parseTimeMinutes(due.time)
    if (targetMinutes === null) return false
    const currentMinutes = now.getHours() * 60 + now.getMinutes()
    return currentMinutes >= targetMinutes
}

export function describeDueWindow(daysBefore = 3) {
    const days = Number(daysBefore)
    if (!Number.isFinite(days) || days <= 0) return 'Solo hoy.'
    if (days === 1) return 'Hoy y mañana.'
    return `Hoy y los próximos ${days} días.`
}

export function formatDueNotificationBody(bills = []) {
    if (!bills.length) return ''
    if (bills.length === 1) {
        return `Próximo vencimiento: ${bills[0].service || 'Vencimiento'}.`
    }
    return `Tenés ${bills.length} vencimientos pendientes próximos.`
}
