import { balances, lastDate, readMonth, savingsPortion, shiftMonth, totals } from './planner.ts'
import { expensePaymentParts, PAYMENT_METHODS } from './constants.ts'
import { getMonthYearKey } from './formatters.ts'
import { summarize } from './reports.ts'
import type { Category, MonthData, StorageAdapter } from '../types/planner.ts'
import type {
    BiCurrentSnapshot,
    BiFutureCommitments,
    BiFutureMonthEntry,
    BiHabits,
    BiHealth,
    BiInsight,
    BiPace,
    BiSnapshot,
    InsightSeverity,
    MonthSummary,
    WhatIfInput,
    WhatIfResult,
} from '../types/analytics.ts'

const toCents = (value: unknown): number => Math.round((Number(value) || 0) * 100)
const fromCents = (value: number): number => Math.round(value) / 100

interface WeekdayMeta {
    id: number
    label: string
    short: string
}

interface SafeReadEntry {
    key: string
    state: 'ok' | 'Sin datos' | 'Error de lectura'
    data: MonthData | null
}

interface IsoDateParts {
    year: number
    month: number
    day: number
}

interface SequenceProgress {
    current: number
    total: number
}

interface HistoryWithData extends MonthSummary {
    key: string
    data: MonthData
}

interface CardAccumulator {
    name: string
    cents: number
    count: number
}

interface PaymentAccumulator {
    label: string
    cents: number
    count: number
}

interface WeekdayAccumulator extends WeekdayMeta {
    cents: number
    count: number
}

interface ConceptAccumulator {
    cents: number
    count: number
    labels: Map<string, number>
}

interface AuthorAccumulator {
    name: string
    cents: number
    count: number
}

interface BuildInsightsParams {
    current: BiCurrentSnapshot
    currentData: MonthData | null
    history: HistoryWithData[]
    categories: ReadonlyArray<Category>
    pace: BiPace
    futureCommitments: BiFutureCommitments
    habits: BiHabits
}

const WEEKDAYS_ORDER: ReadonlyArray<WeekdayMeta> = [
    { id: 1, label: 'Lunes', short: 'Lun' },
    { id: 2, label: 'Martes', short: 'Mar' },
    { id: 3, label: 'Miércoles', short: 'Mié' },
    { id: 4, label: 'Jueves', short: 'Jue' },
    { id: 5, label: 'Viernes', short: 'Vie' },
    { id: 6, label: 'Sábado', short: 'Sáb' },
    { id: 0, label: 'Domingo', short: 'Dom' },
]

const MONTH_SHORT: ReadonlyArray<string> = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']

const SEVERITY_RANK: Record<InsightSeverity, number> = { alert: 0, warning: 1, info: 2, positive: 3 }

function normalizeText(value: string = ''): string {
    return String(value)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim()
}

function safeRead(db: StorageAdapter, key: string): SafeReadEntry {
    try {
        const { raw, data } = readMonth(db, key)
        if (raw === null || !data) return { key, state: 'Sin datos', data: null }
        return { key, state: 'ok', data }
    } catch {
        return { key, state: 'Error de lectura', data: null }
    }
}

function parseIsoParts(isoDate?: string | null): IsoDateParts | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || ''))
    if (!match) return null
    return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) }
}

function parseSequenceProgress(sequence?: string | null): SequenceProgress | null {
    const match = /(\d+)\s*\/\s*(\d+)/.exec(String(sequence || ''))
    if (!match) return null
    const current = Number(match[1])
    const total = Number(match[2])
    if (!Number.isFinite(current) || !Number.isFinite(total) || total < 1) return null
    return { current, total }
}

export function formatMonthShort(monthKey?: string | null): string {
    const match = /^(\d{4})-(\d{2})$/.exec(String(monthKey || ''))
    if (!match) return String(monthKey || '')
    const monthIndex = Number(match[2]) - 1
    return `${MONTH_SHORT[monthIndex] || match[2]} ${match[1].slice(2)}`
}

function roundPct(value: number): number | null {
    if (!Number.isFinite(value)) return null
    return Math.round(value * 1000) / 10
}

function computeHealth(current: BiCurrentSnapshot, data: MonthData | null): BiHealth {
    const hasActivity = Boolean(
        current.hasData && (current.income > 0 || current.spending > 0 || current.savings > 0 || current.pending > 0),
    )
    if (!hasActivity || !data) {
        return { score: null, grade: 'Sin datos', pillars: [] }
    }

    const savingsRate = current.income > 0 ? current.savings / current.income : 0
    const savingsScore = Math.max(0, Math.min(25, Math.round((savingsRate / 0.20) * 25)))

    let cashflowScore = 0
    if (current.income > 0) {
        const ratio = current.projected / current.income
        if (ratio >= 0.15) cashflowScore = 25
        else if (ratio >= 0) cashflowScore = Math.round(15 + (ratio / 0.15) * 10)
        else cashflowScore = Math.max(0, Math.round(15 + ratio * 50))
    } else {
        cashflowScore = current.projected >= 0 ? 12 : 0
    }

    const budgetEntries = Object.entries(data.budgets || {}).filter(([, amount]) => Number(amount) > 0)
    let budgetScore = 15
    let budgetNote = 'Sin presupuestos cargados'
    let exceededCategories = 0
    if (budgetEntries.length > 0) {
        const spentByCat = new Map<string, number>()
        for (const expense of data.expenses) {
            const id = expense.categoryId
            spentByCat.set(id, (spentByCat.get(id) || 0) + toCents(expense.amount))
        }
        let withinBudget = 0
        for (const [catId, budgetAmount] of budgetEntries) {
            const usedCents = spentByCat.get(catId) || 0
            if (usedCents <= toCents(budgetAmount)) withinBudget += 1
            else exceededCategories += 1
        }
        budgetScore = Math.round((withinBudget / budgetEntries.length) * 25)
        budgetNote = exceededCategories === 0
            ? `${withinBudget}/${budgetEntries.length} dentro del límite`
            : `${withinBudget}/${budgetEntries.length} en límite (${exceededCategories} exced.)`
    }

    const debtCents = data.expenses
        .filter(e => e.type === 'debt')
        .reduce((sum, e) => sum + toCents(e.amount), 0)
    const installmentCents = data.expenses
        .filter(e => e.type !== 'debt' && e.type !== 'savings' && e.sequence)
        .reduce((sum, e) => sum + toCents(e.amount), 0)
    const pendingCents = toCents(current.pending)
    const committedRatio = current.income > 0
        ? fromCents(debtCents + installmentCents + pendingCents) / current.income
        : (debtCents + installmentCents + pendingCents > 0 ? 1 : 0)

    let commitmentsScore = 25
    if (committedRatio <= 0.25) commitmentsScore = 25
    else if (committedRatio >= 0.65) commitmentsScore = 0
    else commitmentsScore = Math.round(((0.65 - committedRatio) / 0.40) * 25)

    const total = Math.max(0, Math.min(100, savingsScore + cashflowScore + budgetScore + commitmentsScore))
    const grade: BiHealth['grade'] = total >= 80
        ? 'Excelente'
        : total >= 60
            ? 'Saludable'
            : total >= 40
                ? 'Atención'
                : 'Crítico'

    return {
        score: total,
        grade,
        savingsRate,
        committedRatio,
        exceededCategories,
        pillars: [
            {
                id: 'savings',
                label: 'Tasa de ahorro',
                score: savingsScore,
                max: 25,
                detail: current.income > 0 ? `${roundPct(savingsRate)}% de tus ingresos` : 'Sin ingresos cargados',
            },
            {
                id: 'cashflow',
                label: 'Saldo proyectado',
                score: cashflowScore,
                max: 25,
                detail: current.income > 0 ? `${roundPct(current.projected / current.income)}% proyectado libre` : 'Evaluado sobre saldo neto',
            },
            {
                id: 'budget',
                label: 'Presupuestos',
                score: budgetScore,
                max: 25,
                detail: budgetNote,
            },
            {
                id: 'commitments',
                label: 'Carga de compromisos',
                score: commitmentsScore,
                max: 25,
                detail: current.income > 0 ? `${roundPct(committedRatio)}% en deudas, cuotas y venc.` : 'Sin ingresos cargados',
            },
        ],
    }
}

function buildFutureCommitments(db: StorageAdapter, selectedMonth: string): BiFutureCommitments {
    const months: BiFutureMonthEntry[] = []
    let totalNext6Cents = 0
    let peakMonth: BiFutureCommitments['peakMonth'] = null
    const endingSoon: BiFutureCommitments['endingSoon'] = []

    for (let offset = 1; offset <= 6; offset += 1) {
        const key = shiftMonth(selectedMonth, offset)
        const entry = safeRead(db, key)
        if (!entry.data) {
            months.push({
                key,
                state: entry.state,
                total: 0,
                installmentsTotal: 0,
                otherTotal: 0,
                count: 0,
                byCard: [],
            })
            continue
        }

        const pendingBills = (entry.data.maturities || []).filter(m => m.status === 'pending')
        let installmentsCents = 0
        let otherCents = 0
        const cardsMap = new Map<string, CardAccumulator>()

        for (const bill of pendingBills) {
            const amountCents = toCents(bill.amount)
            const isSeries = Boolean(bill.sequence || bill.seriesId)
            if (isSeries) installmentsCents += amountCents
            else otherCents += amountCents

            if (bill.card) {
                const prev = cardsMap.get(bill.card) || { name: bill.card, cents: 0, count: 0 }
                prev.cents += amountCents
                prev.count += 1
                cardsMap.set(bill.card, prev)
            }

            if (offset <= 3 && isSeries && bill.sequence) {
                const progress = parseSequenceProgress(bill.sequence)
                if (progress && progress.current === progress.total) {
                    endingSoon.push({
                        service: bill.service || 'Cuota',
                        card: bill.card || '',
                        finalMonth: key,
                        amount: fromCents(amountCents),
                        sequence: bill.sequence,
                    })
                }
            }
        }

        const totalCents = installmentsCents + otherCents
        totalNext6Cents += totalCents
        const row: BiFutureMonthEntry = {
            key,
            state: 'ok',
            total: fromCents(totalCents),
            installmentsTotal: fromCents(installmentsCents),
            otherTotal: fromCents(otherCents),
            count: pendingBills.length,
            byCard: [...cardsMap.values()]
                .map(c => ({ name: c.name, amount: fromCents(c.cents), count: c.count }))
                .sort((a, b) => b.amount - a.amount),
        }
        months.push(row)
        if (row.total > 0 && (!peakMonth || row.total > peakMonth.total)) {
            peakMonth = { key: row.key, total: row.total, count: row.count }
        }
    }

    endingSoon.sort((a, b) => a.finalMonth.localeCompare(b.finalMonth) || b.amount - a.amount)

    return {
        months,
        totalNext6Months: fromCents(totalNext6Cents),
        peakMonth,
        endingSoon,
    }
}

function buildHabits(data: MonthData | null, spendingTotal: number): BiHabits {
    const emptyWeek = WEEKDAYS_ORDER.map(d => ({ ...d, amount: 0, count: 0, share: 0 }))
    const spendingCents = toCents(spendingTotal)
    const threshold = spendingTotal > 0
        ? Math.min(25000, Math.max(5000, Math.round(spendingTotal * 0.03)))
        : 15000

    if (!data) {
        return {
            byPaymentMethod: [],
            byWeekday: emptyWeek,
            peakDay: null,
            topConcepts: [],
            smallExpenses: { threshold, count: 0, total: 0, share: 0 },
            byAuthor: [],
        }
    }

    const nonSavings = (data.expenses || []).filter(e => e.type !== 'savings')
    const paymentMap = new Map<string, PaymentAccumulator>()
    const weekdayMap = new Map<number, WeekdayAccumulator>(
        WEEKDAYS_ORDER.map(d => [d.id, { ...d, cents: 0, count: 0 }]),
    )
    const conceptMap = new Map<string, ConceptAccumulator>()
    const authorMap = new Map<string, AuthorAccumulator>()
    let hasAuthor = false

    let smallCount = 0
    let smallCents = 0

    for (const expense of nonSavings) {
        const amountCents = toCents(expense.amount)
        const partsList = expensePaymentParts(expense)
        for (const part of partsList) {
            const label = part.card
                || (part.method ? (PAYMENT_METHODS.find(m => m.id === part.method)?.label || part.method) : '')
                || 'Sin especificar'
            const pEntry = paymentMap.get(label) || { label, cents: 0, count: 0 }
            pEntry.cents += toCents(part.amount)
            pEntry.count += 1
            paymentMap.set(label, pEntry)
        }

        const parts = parseIsoParts(expense.date)
        if (parts) {
            const dow = new Date(parts.year, parts.month - 1, parts.day).getDay()
            const wEntry = weekdayMap.get(dow)
            if (wEntry) {
                wEntry.cents += amountCents
                wEntry.count += 1
            }
        }

        const norm = normalizeText(expense.description)
        if (norm) {
            const cEntry = conceptMap.get(norm) || { cents: 0, count: 0, labels: new Map<string, number>() }
            cEntry.cents += amountCents
            cEntry.count += 1
            const rawLabel = String(expense.description || '').trim()
            cEntry.labels.set(rawLabel, (cEntry.labels.get(rawLabel) || 0) + 1)
            conceptMap.set(norm, cEntry)
        }

        if (!expense.sequence && !expense.maturityId && amountCents > 0 && amountCents <= toCents(threshold)) {
            smallCount += 1
            smallCents += amountCents
        }

        if (expense.addedBy) hasAuthor = true
        const author = String(expense.addedBy || '').trim() || 'Sin autor'
        const aEntry = authorMap.get(author) || { name: author, cents: 0, count: 0 }
        aEntry.cents += amountCents
        aEntry.count += 1
        authorMap.set(author, aEntry)
    }

    const totalShare = (centsValue: number): number => (spendingCents > 0 ? centsValue / spendingCents : 0)

    const byPaymentMethod = [...paymentMap.values()]
        .map(item => ({
            label: item.label,
            amount: fromCents(item.cents),
            count: item.count,
            share: totalShare(item.cents),
        }))
        .sort((a, b) => b.amount - a.amount || b.count - a.count)

    const byWeekday = WEEKDAYS_ORDER.map(day => {
        const entry = weekdayMap.get(day.id) ?? { cents: 0, count: 0 }
        return {
            id: day.id,
            label: day.label,
            short: day.short,
            amount: fromCents(entry.cents),
            count: entry.count,
            share: totalShare(entry.cents),
        }
    })

    let peakDay: BiHabits['peakDay'] = null
    for (const day of byWeekday) {
        if (day.amount > 0 && (!peakDay || day.amount > peakDay.amount)) {
            peakDay = { id: day.id, label: day.label, amount: day.amount, count: day.count }
        }
    }

    const topConcepts = [...conceptMap.values()]
        .map(entry => {
            let bestLabel = ''
            let bestCount = -1
            for (const [label, count] of entry.labels.entries()) {
                if (count > bestCount) {
                    bestLabel = label
                    bestCount = count
                }
            }
            return {
                label: bestLabel,
                amount: fromCents(entry.cents),
                count: entry.count,
                avgTicket: fromCents(entry.count > 0 ? entry.cents / entry.count : 0),
            }
        })
        .sort((a, b) => b.amount - a.amount || b.count - a.count)
        .slice(0, 6)

    const byAuthor = hasAuthor
        ? [...authorMap.values()]
            .map(item => ({
                name: item.name,
                amount: fromCents(item.cents),
                count: item.count,
                share: totalShare(item.cents),
            }))
            .sort((a, b) => b.amount - a.amount)
        : []

    return {
        byPaymentMethod,
        byWeekday,
        peakDay,
        topConcepts,
        smallExpenses: {
            threshold,
            count: smallCount,
            total: fromCents(smallCents),
            share: totalShare(smallCents),
        },
        byAuthor,
    }
}

function formatMoneyInline(value: unknown): string {
    const abs = Math.abs(Number(value) || 0)
    return '$' + Math.round(abs).toLocaleString('es-AR')
}

function buildInsights({
    current,
    currentData,
    history,
    categories,
    pace,
    futureCommitments,
    habits,
}: BuildInsightsParams): BiInsight[] {
    const insights: BiInsight[] = []
    if (!current.hasData || !currentData) return insights

    const categoryNames = new Map((categories || []).map(c => [c.id, c.name]))
    const currentByCat = new Map<string, number>()
    for (const expense of currentData.expenses || []) {
        currentByCat.set(expense.categoryId, (currentByCat.get(expense.categoryId) || 0) + toCents(expense.amount))
    }

    for (const [catId, budgetAmount] of Object.entries(currentData.budgets || {})) {
        const budgetCents = toCents(budgetAmount)
        if (budgetCents <= 0) continue
        const usedCents = currentByCat.get(catId) || 0
        if (usedCents > budgetCents) {
            const over = fromCents(usedCents - budgetCents)
            const name = categoryNames.get(catId) || 'Sin categoría'
            insights.push({
                id: `over-${catId}`,
                severity: 'alert',
                title: `${name} superó el presupuesto`,
                detail: `Excedido en ${formatMoneyInline(over)} (${Math.round((usedCents / budgetCents) * 100)}% del límite).`,
            })
        }
    }

    if (history.length > 0) {
        const histSums = new Map<string, number>()
        for (const hMonth of history) {
            const seen = new Map<string, number>()
            for (const expense of hMonth.data.expenses || []) {
                if (expense.type === 'savings') continue
                seen.set(expense.categoryId, (seen.get(expense.categoryId) || 0) + toCents(expense.amount))
            }
            for (const [catId, centsVal] of seen.entries()) {
                histSums.set(catId, (histSums.get(catId) || 0) + centsVal)
            }
        }

        const currentSpendingByCat = new Map<string, number>()
        for (const expense of currentData.expenses || []) {
            if (expense.type === 'savings') continue
            currentSpendingByCat.set(expense.categoryId, (currentSpendingByCat.get(expense.categoryId) || 0) + toCents(expense.amount))
        }

        for (const [catId, usedCents] of currentSpendingByCat.entries()) {
            const totalHistCents = histSums.get(catId) || 0
            if (totalHistCents <= 0) continue
            const avgCents = totalHistCents / history.length
            const diffCents = usedCents - avgCents
            if (usedCents >= avgCents * 1.25 && diffCents >= toCents(5000)) {
                const pct = Math.round(((usedCents - avgCents) / avgCents) * 100)
                const name = categoryNames.get(catId) || 'Sin categoría'
                insights.push({
                    id: `spike-${catId}`,
                    severity: 'warning',
                    title: `${name} subió ${pct}% vs. tu promedio`,
                    detail: `Llevás ${formatMoneyInline(fromCents(usedCents))} frente a ${formatMoneyInline(fromCents(avgCents))} habituales.`,
                })
            }
        }
    }

    if (current.income > 0 && futureCommitments.peakMonth) {
        const share = futureCommitments.peakMonth.total / current.income
        if (share > 0.35) {
            insights.push({
                id: 'future-peak',
                severity: 'warning',
                title: `Pico de compromisos en ${formatMonthShort(futureCommitments.peakMonth.key)}`,
                detail: `${formatMoneyInline(futureCommitments.peakMonth.total)} pendientes (${Math.round(share * 100)}% de tus ingresos actuales).`,
            })
        }
    }

    if (habits.smallExpenses.count >= 4 && habits.smallExpenses.share >= 0.12) {
        insights.push({
            id: 'small-expenses',
            severity: 'info',
            title: 'Gastos hormiga significativos',
            detail: `${habits.smallExpenses.count} consumos chicos suman ${formatMoneyInline(habits.smallExpenses.total)} (${Math.round(habits.smallExpenses.share * 100)}% del gasto).`,
        })
    }

    if (current.income > 0 && current.savings / current.income >= 0.20) {
        insights.push({
            id: 'savings-goal',
            severity: 'positive',
            title: 'Meta de ahorro sólida',
            detail: `Estás ahorrando el ${roundPct(current.savings / current.income)}% de tus ingresos este mes.`,
        })
    }

    if (pace.avg3mSpending !== null && pace.avg3mSpending > 0 && current.spending <= pace.avg3mSpending * 0.90) {
        const dropPct = Math.round(((pace.avg3mSpending - current.spending) / pace.avg3mSpending) * 100)
        insights.push({
            id: 'spending-down',
            severity: 'positive',
            title: `Gastás ${dropPct}% menos que tu promedio`,
            detail: `Buen ritmo frente a los ${formatMoneyInline(pace.avg3mSpending)} de meses previos.`,
        })
    }

    return insights
        .sort((a, b) => (SEVERITY_RANK[a.severity] ?? 9) - (SEVERITY_RANK[b.severity] ?? 9))
        .slice(0, 6)
}

export function buildBiSnapshot(
    db: StorageAdapter,
    selectedMonth: string,
    categories: ReadonlyArray<Category> = [],
    now: Date = new Date(),
): BiSnapshot {
    const currentEntry = safeRead(db, selectedMonth)
    const todayKey = getMonthYearKey(now)
    const daysInMonth = Number(lastDate(selectedMonth).slice(-2))
    const daysElapsed = selectedMonth === todayKey
        ? Math.max(1, Math.min(daysInMonth, now.getDate()))
        : daysInMonth

    let current: BiCurrentSnapshot = {
        key: selectedMonth,
        hasData: false,
        state: currentEntry.state,
        income: 0,
        spending: 0,
        savings: 0,
        available: 0,
        pending: 0,
        projected: 0,
        extra: 0,
        closing: 0,
        budget: 0,
    }

    if (currentEntry.data) {
        const summary = summarize(currentEntry.data, now)
        const baseBalances = balances(currentEntry.data)
        const totalBudgeted = totals(currentEntry.data).totalBudgeted
        current = {
            key: selectedMonth,
            hasData: true,
            state: 'ok',
            ...summary,
            income: baseBalances.income,
            available: baseBalances.available,
            pending: baseBalances.pending,
            projected: baseBalances.projected,
            budget: totalBudgeted,
        }
    }

    const prevMonthKey = shiftMonth(selectedMonth, -1)
    let prevMonthEntry: SafeReadEntry | null = null
    const history: HistoryWithData[] = []
    for (let offset = 1; offset <= 6 && history.length < 3; offset += 1) {
        const key = shiftMonth(selectedMonth, -offset)
        const entry = safeRead(db, key)
        if (offset === 1) prevMonthEntry = entry
        if (entry.data) {
            const summary = summarize(entry.data, now)
            history.push({ key, data: entry.data, ...summary })
        }
    }

    const prevSpending = prevMonthEntry?.data ? summarize(prevMonthEntry.data, now).spending : null
    const momSpendingDelta = prevSpending !== null ? fromCents(toCents(current.spending) - toCents(prevSpending)) : null
    const momSpendingPct = prevSpending !== null && prevSpending > 0
        ? (current.spending - prevSpending) / prevSpending
        : null

    const avg3mSpending = history.length > 0
        ? fromCents(history.reduce((sum, m) => sum + toCents(m.spending), 0) / history.length)
        : null
    const vsAvg3mPct = avg3mSpending !== null && avg3mSpending > 0
        ? (current.spending - avg3mSpending) / avg3mSpending
        : null

    const variableCents = currentEntry.data
        ? currentEntry.data.expenses
            .filter(e => !e.sequence && !e.maturityId && e.type !== 'savings' && savingsPortion(e) < e.amount)
            .reduce((sum, e) => sum + toCents(e.amount), 0)
        : 0

    const pace: BiPace = {
        prevMonthKey,
        momSpendingDelta,
        momSpendingPct,
        avg3mSpending,
        vsAvg3mPct,
        dailyVariableAvg: fromCents(variableCents / daysElapsed),
        daysElapsed,
        daysInMonth,
        historyMonthsCount: history.length,
    }

    const health = computeHealth(current, currentEntry.data)
    const futureCommitments = buildFutureCommitments(db, selectedMonth)
    const habits = buildHabits(currentEntry.data, current.spending)
    const insights = buildInsights({
        current,
        currentData: currentEntry.data,
        history,
        categories,
        pace,
        futureCommitments,
        habits,
    })

    return {
        selectedMonth,
        current,
        history: history.map(({ key, income, spending, savings, available, pending, projected }) => ({
            key, income, spending, savings, available, pending, projected,
        })),
        pace,
        health,
        futureCommitments,
        habits,
        insights,
    }
}

export function simulateWhatIf(snapshot: BiSnapshot, scenario: WhatIfInput = {}): WhatIfResult {
    const rawAmount = Number(scenario.amount)
    const amount = Number.isFinite(rawAmount) && rawAmount > 0 ? rawAmount : 0
    const rawInstallments = Math.round(Number(scenario.installments) || 1)
    const installments = Math.min(24, Math.max(1, rawInstallments))
    const rawSavingsDelta = Number(scenario.monthlySavingsDelta)
    const monthlySavingsDelta = Number.isFinite(rawSavingsDelta) ? rawSavingsDelta : 0

    const totalCents = toCents(amount)
    const baseInstallmentCents = Math.floor(totalCents / installments)
    const remainderCents = totalCents % installments
    const savingsDeltaCents = toCents(monthlySavingsDelta)

    const referenceIncomeCents = toCents(snapshot?.current?.income || 0)
    const referenceSpendingCents = toCents(snapshot?.pace?.avg3mSpending ?? snapshot?.current?.spending ?? 0)
    const currentProjectedCents = toCents(snapshot?.current?.projected || 0)
    const futureMonths = snapshot?.futureCommitments?.months || []

    const months: WhatIfResult['months'] = []
    let negativeMonths = 0
    let minBalanceCents = Infinity

    for (let offset = 0; offset < 6; offset += 1) {
        const key = offset === 0 ? snapshot.selectedMonth : (futureMonths[offset - 1]?.key || shiftMonth(snapshot.selectedMonth, offset))
        const futureTotalCents = offset === 0 ? 0 : toCents(futureMonths[offset - 1]?.total || 0)
        const baseCents = offset === 0
            ? currentProjectedCents
            : referenceIncomeCents - referenceSpendingCents - futureTotalCents

        const installmentCents = offset < installments
            ? baseInstallmentCents + (offset < remainderCents ? 1 : 0)
            : 0
        const extraCostCents = installmentCents + savingsDeltaCents
        const newBalanceCents = baseCents - extraCostCents

        if (newBalanceCents < 0) negativeMonths += 1
        if (newBalanceCents < minBalanceCents) minBalanceCents = newBalanceCents

        months.push({
            key,
            baseBalance: fromCents(baseCents),
            extraCost: fromCents(extraCostCents),
            newBalance: fromCents(newBalanceCents),
        })
    }

    const minBalance = Number.isFinite(minBalanceCents) ? fromCents(minBalanceCents) : 0
    const firstInstallment = installments > 0 ? fromCents(baseInstallmentCents + (remainderCents > 0 ? 1 : 0)) : 0
    const referenceIncome = fromCents(referenceIncomeCents)

    let verdict: WhatIfResult['verdict'] = 'Viable'
    if (negativeMonths > 0) verdict = 'Riesgo de déficit'
    else if (referenceIncome > 0 && minBalance < referenceIncome * 0.10) verdict = 'Ajustado'
    else if (referenceIncome === 0 && amount > 0 && minBalance === 0) verdict = 'Ajustado'

    return {
        monthlyInstallment: firstInstallment,
        totalAdded: fromCents(totalCents),
        months,
        negativeMonths,
        minBalance,
        verdict,
    }
}
