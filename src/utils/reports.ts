import { balances, lastDate, readMonth, savingsPortion, shiftMonth, sumAmounts, totals } from './planner.ts'
import { paymentMethodLabel } from './constants.ts'
import { getMonthYearKey } from './formatters.ts'
import type { Category, MonthData, StorageAdapter } from '../types/planner.ts'
import type {
    AnnualMonthEntry,
    AnnualReport,
    CategoryBreakdown,
    MetricKey,
    MonthSummary,
    ReportMovementRow,
    ReportTable,
} from '../types/analytics.ts'

export const labels: string[] = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']
export const metrics: Record<MetricKey, string> = {
    income: 'Ingresos',
    spending: 'Gastos',
    savings: 'Ahorro',
    available: 'Disponible',
    pending: 'Pendiente',
    budget: 'Presupuesto',
}

export function summarize(data: MonthData, now: Date = new Date()): MonthSummary {
    const { income, available, pending, projected, fromSavings } = balances(data)
    const spending = sumAmounts(data.expenses.filter(e => e.type !== 'savings'))
    const savings = sumAmounts(data.expenses.filter(e => e.type === 'savings'))
    const today = getMonthYearKey(now)
    const elapsed = now.getDate()
    const days = Number(lastDate(data.monthKey).slice(-2))
    const variable = data.expenses.filter(e => !e.sequence && !e.maturityId && e.type !== 'savings'
        && savingsPortion(e) < e.amount
        && e.date.startsWith(today + '-') && Number(e.date.slice(-2)) <= elapsed)
    const extra = data.monthKey === today
        ? Math.round(sumAmounts(variable) * 100 * (days - elapsed) / elapsed) / 100 : 0
    return {
        income,
        spending,
        savings,
        available,
        pending,
        projected,
        fromSavings,
        extra,
        closing: Math.round((projected - extra) * 100) / 100,
        budget: totals(data).totalBudgeted,
    }
}

export function annualReport(
    db: StorageAdapter,
    selected: string,
    categories: ReadonlyArray<Category>,
    now: Date = new Date(),
): AnnualReport {
    const year = selected.slice(0, 4)
    const currentKey = getMonthYearKey(now)
    const names = new Map(categories.map(c => [c.id, c.name]))
    function read(key: string): AnnualMonthEntry {
        try {
            const { raw, data } = readMonth(db, key)
            if (raw === null) return { key, state: 'Sin datos' }
            return { key, data, ...summarize(data, now) }
        } catch {
            return { key, state: 'Error de lectura' }
        }
    }
    const months = labels.map((_, i) => read(year + '-' + String(i + 1).padStart(2, '0')))
    const current = months.find(m => m.key === selected)
    const previous = months.find(m => m.key === shiftMonth(selected, -1)) || read(shiftMonth(selected, -1))
    const recorded = months.filter(
        (m): m is Extract<AnnualMonthEntry, { data: MonthData }> => Boolean(m.data),
    )
    const fields = Object.keys(metrics) as MetricKey[]
    const total = Object.fromEntries(fields.map(k =>
        [k, recorded.reduce((sum, m) => sum + Math.round(m[k] * 100), 0) / 100])) as Record<MetricKey, number>
    const breakdown = new Map<string, { name: string; budget: number; amount: number }>()
    const movements: ReportMovementRow[] = []
    for (const { key, data } of recorded) {
        function category(id: string): { name: string; budget: number; amount: number } {
            let entry = breakdown.get(id)
            if (!entry) {
                entry = { name: names.get(id) || 'Sin categoría', budget: 0, amount: 0 }
                breakdown.set(id, entry)
            }
            return entry
        }
        for (const [id, amount] of Object.entries(data.budgets)) category(id).budget += Math.round(amount * 100)
        for (const e of data.expenses) {
            category(e.categoryId).amount += Math.round(e.amount * 100)
            movements.push([key, e.date, e.description, category(e.categoryId).name, e.type === 'savings' ? 'Ahorro' : 'Gasto', paymentMethodLabel(e), e.amount])
        }
    }
    const distribution: CategoryBreakdown[] = [...breakdown.values()].map(c => ({
        ...c, budget: c.budget / 100, amount: c.amount / 100, share: total.budget ? c.budget / 100 / total.budget : 0,
    })).sort((a, b) => b.budget - a.budget || b.amount - a.amount)
    return { year, months, current, previous, recorded, total, distribution, movements, currentKey }
}

export function reportTables(report: AnnualReport): ReportTable[] {
    const { months, distribution, movements, total } = report
    const fields = Object.keys(metrics) as MetricKey[]
    return [
        {
            name: 'Resumen',
            headers: ['Mes', ...Object.values(metrics)],
            numeric: 1,
            rows: [
                ...months.map(m => m.data ? [m.key, ...fields.map(k => m[k])] : [m.key, m.state]),
                ['Total', ...fields.map(k => total[k])],
            ],
        },
        {
            name: 'Categorías',
            headers: ['Categoría', 'Presupuesto', 'Uso con ahorro', 'Participación'],
            numeric: 1,
            rows: distribution.map(c => [c.name, c.budget, c.amount, c.share]),
        },
        {
            name: 'Movimientos',
            headers: ['Mes', 'Fecha', 'Concepto', 'Categoría', 'Clase', 'Medio de pago', 'Monto'],
            numeric: 6,
            rows: movements,
        },
    ]
}
