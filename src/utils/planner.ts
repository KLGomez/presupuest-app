import { getMonthYearKey } from './formatters.ts'
import type {
    BalancesSummary,
    CardCatalogResult,
    CardCatalogSnapshot,
    Category,
    CategoryCatalogResult,
    CategoryCatalogSnapshot,
    EditExpenseFields,
    EditMaturityFields,
    Expense,
    Maturity,
    MonthData,
    MonthSnapshot,
    NewExpenseInput,
    NewMaturityInput,
    PaymentSplit,
    PlannerBackup,
    PlannerEntries,
    ScheduleMode,
    StorageAdapter,
    TotalsSummary,
} from '../types/planner.ts'

export function defaultDate(month: string, now: Date = new Date()): string {
    const day = month === getMonthYearKey(now) ? now.getDate() : 1
    return month + '-' + String(day).padStart(2, '0')
}

export function lastDate(month: string): string {
    const [year, number] = month.split('-').map(Number)
    return month + '-' + new Date(year, number, 0).getDate()
}

function check(condition: unknown): asserts condition {
    if (!condition) throw new Error('Datos del planner inválidos')
}
const money = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0
const cents = (value: number): number => Math.round(value * 100)

export function totals({ budgets, expenses }: Pick<MonthData, 'budgets' | 'expenses'>): TotalsSummary {
    const spent = expenses.reduce((sum, e) => sum + cents(e.amount), 0)
    const planned = Object.values(budgets).reduce((sum, value) => sum + cents(value), 0)
    return { totalExpensesAll: spent / 100, totalBudgeted: planned / 100, difference: (planned - spent) / 100 }
}

export function newId(): string {
    return crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
}

export function register(data: MonthData, expense: NewExpenseInput): MonthData {
    check(expense.date?.startsWith(data.monthKey + '-') && validDate(expense.date))
    check(money(expense.amount) && expense.amount > 0 && expense.description.trim())
    const entry: Expense = { ...expense, id: newId() }
    let maturities = data.maturities
    if (expense.maturityId) {
        const bill = maturities.find(m => m.id === expense.maturityId)
        check(bill?.status === 'pending' && !bill.expenseId)
        maturities = maturities.map(m => m === bill ? { ...m, status: 'paid', expenseId: entry.id } : m)
    }
    return { ...data, maturities, expenses: [entry, ...data.expenses] }
}

export function removeExpense(data: MonthData, id: string): MonthData {
    return {
        ...data,
        expenses: data.expenses.filter(e => e.id !== id),
        maturities: data.maturities.map(m => {
            if (m.expenseId !== id) return m
            const pending: Maturity = { ...m, status: 'pending' }
            delete pending.expenseId
            return pending
        }),
    }
}

const validDate = (date: unknown): date is string =>
    typeof date === 'string'
    && /^\d{4}-\d{2}-\d{2}$/.test(date)
    && Number.isFinite(Date.parse(date))
    && new Date(date).toISOString().slice(0, 10) === date
const record = (value: unknown): value is Record<string, unknown> =>
    Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const string = (value: unknown): value is string => typeof value === 'string' && value.length > 0
const monthPattern = /^planner-\d{4}-(0[1-9]|1[0-2])$/

export interface SavingsPortionInput {
    amount: number
    fromSavings?: boolean
    paymentMethod?: string
    payments?: ReadonlyArray<Pick<PaymentSplit, 'method' | 'amount'>>
}

export function savingsPortion(expense?: SavingsPortionInput | null): number {
    if (!expense) return 0
    if (Array.isArray(expense.payments) && expense.payments.length > 0) {
        return expense.payments
            .filter(p => p.method === 'savings')
            .reduce((sum, p) => sum + cents(p.amount), 0) / 100
    }
    if (expense.fromSavings === true || expense.paymentMethod === 'savings') {
        return cents(expense.amount) / 100
    }
    return 0
}

export interface CardPortionInput {
    amount: number
    card?: string
    payments?: ReadonlyArray<Pick<PaymentSplit, 'card' | 'amount'>>
}

export function cardPortion(expense: CardPortionInput | null | undefined, cardName: string): number {
    if (!expense || !cardName) return 0
    if (Array.isArray(expense.payments) && expense.payments.length > 0) {
        return expense.payments
            .filter(p => p.card === cardName)
            .reduce((sum, p) => sum + cents(p.amount), 0) / 100
    }
    return expense.card === cardName ? cents(expense.amount) / 100 : 0
}

function validateMonth(monthKey: string, value: unknown): MonthData {
    check(monthPattern.test('planner-' + monthKey) && record(value))
    check(!value.monthKey || value.monthKey === monthKey)
    const data: Record<string, unknown> = { maturities: [], incomes: [], goals: [], ...value, monthKey }
    const incomes = data.incomes
    const goals = data.goals
    for (const list of [incomes, goals]) {
        check(
            Array.isArray(list)
            && list.every(item => record(item) && string(item.id) && string(item.name) && money(item.amount) && item.amount > 0),
        )
        check(new Set(list.map(item => (item as Record<string, unknown>).id)).size === list.length)
    }
    const goalIds = new Set((goals as Array<{ id: string }>).map(goal => goal.id))
    const rawExpenses = data.expenses
    const rawMaturities = data.maturities
    check(Array.isArray(rawExpenses) && Array.isArray(rawMaturities))
    for (const row of [...rawExpenses, ...rawMaturities]) {
        check(record(row))
        if (row.card != null) check(typeof row.card === 'string')
        if (row.paymentMethod != null) check(typeof row.paymentMethod === 'string')
        if (row.fromSavings != null) {
            check(typeof row.fromSavings === 'boolean')
            if (row.fromSavings === true) check(row.type !== 'savings')
        }
        if (row.payments != null) {
            check(Array.isArray(row.payments) && row.payments.length >= 2)
            let splitSum = 0
            for (const part of row.payments) {
                check(record(part) && string(part.method) && money(part.amount) && part.amount > 0)
                if (part.card != null) check(typeof part.card === 'string')
                splitSum += cents(part.amount)
            }
            check(money(row.amount) && splitSum === cents(row.amount))
        }
        if (row.sequence != null) check(string(row.sequence))
        if (row.addedBy != null) check(typeof row.addedBy === 'string')
        if (row.goalId) {
            const canLinkGoal =
                row.type === 'savings'
                || row.fromSavings === true
                || savingsPortion(row as unknown as SavingsPortionInput) > 0
            check(canLinkGoal && typeof row.goalId === 'string' && goalIds.has(row.goalId))
        }
    }
    check(money(data.income) && record(data.budgets) && Object.values(data.budgets).every(money))
    for (const rows of [rawExpenses, rawMaturities]) {
        check(rows.every(r => record(r) && string(r.id) && money(r.amount) && validDate(r.date)))
        check(new Set(rows.map(r => (r as Record<string, unknown>).id)).size === rows.length)
    }
    const expenses = rawExpenses as Array<Record<string, unknown>>
    const maturities = rawMaturities as Array<Record<string, unknown>>
    // Preserve historic expenses even when the original app stored them in another month.
    for (const e of expenses) {
        check(string(e.description) && string(e.categoryId) && string(e.type))
        if (e.maturityId) check(maturities.some(m => m.id === e.maturityId && m.expenseId === e.id))
    }
    for (const m of maturities) {
        check(string(m.service) && (m.status === 'pending' || m.status === 'paid'))
        if (m.expenseId) check(m.status === 'paid' && expenses.some(e => e.id === m.expenseId && e.maturityId === m.id))
    }
    return data as unknown as MonthData
}

export function readMonth(db: StorageAdapter, monthKey: string): MonthSnapshot {
    const raw = db.getItem('planner-' + monthKey)
    const value: unknown = raw === null ? { income: 0, budgets: {}, expenses: [] } : JSON.parse(raw)
    return { raw, data: validateMonth(monthKey, value) }
}

export function saveMonth(db: StorageAdapter, snapshot: MonthSnapshot, next: MonthData): MonthSnapshot {
    const key = 'planner-' + snapshot.data.monthKey
    const data = validateMonth(snapshot.data.monthKey, next)
    check(db.getItem(key) === snapshot.raw)
    const raw = JSON.stringify(data)
    db.setItem(key, raw)
    return { raw, data }
}

export function validateCategories(value: unknown): Category[] {
    check(
        Array.isArray(value)
        && value.length
        && value.every(c => record(c) && string(c.id) && string(c.name) && string(c.color)),
    )
    return value as Category[]
}

export function backup(db: StorageAdapter): PlannerBackup {
    const entries: PlannerEntries = {}
    for (let i = 0; i < db.length; i++) {
        const key = db.key(i)
        if (key && (monthPattern.test(key) || key === 'planner-categories' || key === 'planner-cards')) {
            const raw = db.getItem(key)
            if (raw !== null) entries[key] = JSON.parse(raw) as MonthData | Category[] | string[]
        }
    }
    return { version: 1, entries }
}

export function restore(db: StorageAdapter, copy: unknown): void {
    check(record(copy) && copy.version === 1 && record(copy.entries))
    const entries = Object.entries(copy.entries)
    check(entries.length)
    for (const [key, value] of entries) {
        if (key === 'planner-cards') validateCards(value)
        else if (key === 'planner-categories') validateCategories(value)
        else {
            check(monthPattern.test(key))
            validateMonth(key.slice(8), value)
        }
    }
    writeEntries(db, entries)
}

function writeEntries(db: StorageAdapter, entries: ReadonlyArray<readonly [string, unknown]>): void {
    const previous = new Map<string, string | null>()
    try {
        for (const [key, value] of entries) {
            const before = db.getItem(key)
            db.setItem(key, JSON.stringify(value))
            previous.set(key, before)
        }
    } catch (error) {
        for (const [key, raw] of [...previous].reverse()) {
            if (raw === null) db.removeItem(key)
            else db.setItem(key, raw)
        }
        throw error
    }
}

export function validateCards(cards: unknown): string[] {
    check(Array.isArray(cards) && cards.every(string) && new Set(cards).size === cards.length)
    return cards
}

export function addCategoryInDb(
    db: StorageAdapter,
    snapshot: CategoryCatalogSnapshot,
    label: string,
    color: string,
): CategoryCatalogResult {
    const name = typeof label === 'string' ? label.trim() : ''
    const tone = typeof color === 'string' ? color.trim() : ''
    check(string(name) && string(tone))
    check(!snapshot.categories.some(c => c.name.toLowerCase() === name.toLowerCase()))
    check(db.getItem('planner-categories') === snapshot.categoryRaw)
    const next = validateCategories([...snapshot.categories, { id: newId(), name, color: tone }])
    const raw = JSON.stringify(next)
    db.setItem('planner-categories', raw)
    return { categories: next, categoryRaw: raw }
}

export function updateCategoryInDb(
    db: StorageAdapter,
    snapshot: CategoryCatalogSnapshot,
    id: string,
    name: string,
    color?: string,
): CategoryCatalogResult {
    check(string(id) && snapshot.categories.some(c => c.id === id))
    const trimmed = typeof name === 'string' ? name.trim() : ''
    check(string(trimmed))
    check(!snapshot.categories.some(c => c.id !== id && c.name.toLowerCase() === trimmed.toLowerCase()))
    check(db.getItem('planner-categories') === snapshot.categoryRaw)
    const next = validateCategories(
        snapshot.categories.map(c => c.id === id ? { ...c, name: trimmed, color: color || c.color } : c),
    )
    const raw = JSON.stringify(next)
    db.setItem('planner-categories', raw)
    return { categories: next, categoryRaw: raw }
}

export function removeCategoryInDb(
    db: StorageAdapter,
    snapshot: CategoryCatalogSnapshot,
    id: string,
    protectedIds: ReadonlySet<string> | readonly string[] = [],
): CategoryCatalogResult {
    const isProtected = 'has' in protectedIds ? protectedIds.has(id) : protectedIds.includes(id)
    check(string(id) && !isProtected)
    check(snapshot.categories.length > 1 && snapshot.categories.some(c => c.id === id))
    check(db.getItem('planner-categories') === snapshot.categoryRaw)
    const next = validateCategories(snapshot.categories.filter(c => c.id !== id))
    const raw = JSON.stringify(next)
    db.setItem('planner-categories', raw)
    return { categories: next, categoryRaw: raw }
}

export function addCardInDb(
    db: StorageAdapter,
    snapshot: CardCatalogSnapshot,
    label: string,
): CardCatalogResult {
    const name = typeof label === 'string' ? label.trim() : ''
    check(string(name))
    check(!snapshot.cards.some(c => c.toLowerCase() === name.toLowerCase()))
    check(db.getItem('planner-cards') === snapshot.cardRaw)
    const next = validateCards([...snapshot.cards, name])
    const raw = JSON.stringify(next)
    db.setItem('planner-cards', raw)
    return { cards: next, cardRaw: raw }
}

export function removeCardInDb(
    db: StorageAdapter,
    snapshot: CardCatalogSnapshot,
    name: string,
): CardCatalogResult {
    check(db.getItem('planner-cards') === snapshot.cardRaw)
    const next = validateCards(snapshot.cards.filter(c => c !== name))
    const raw = JSON.stringify(next)
    db.setItem('planner-cards', raw)
    return { cards: next, cardRaw: raw }
}

export function shiftMonth(key: string, offset: number): string {
    const [year, month] = key.split('-').map(Number)
    return getMonthYearKey(new Date(year, month - 1 + offset, 1))
}

export const sumAmounts = (rows: ReadonlyArray<{ amount: number }>): number =>
    rows.reduce((sum, row) => sum + cents(row.amount), 0) / 100

export function balances(data: MonthData): BalancesSummary {
    const income = cents(data.income) + cents(sumAmounts(data.incomes || []))
    const fromSavingsCents = data.expenses.reduce((sum, e) => sum + cents(savingsPortion(e)), 0)
    const available = income - (cents(sumAmounts(data.expenses)) - fromSavingsCents)
    const pending = sumAmounts(data.maturities.filter(m => m.status === 'pending'))
    return {
        income: income / 100,
        available: available / 100,
        pending,
        projected: (available - cents(pending)) / 100,
        fromSavings: fromSavingsCents / 100,
    }
}

export function copyBudgets(db: StorageAdapter, data: MonthData): MonthData {
    const previous = readMonth(db, shiftMonth(data.monthKey, -1)).data
    return { ...data, budgets: { ...previous.budgets, ...data.budgets } }
}

export function editExpense(data: MonthData, id: string, fields: EditExpenseFields): MonthData {
    const original = data.expenses.find(e => e.id === id)
    check(original && fields.date.startsWith(data.monthKey + '-') && validDate(fields.date))
    check(money(fields.amount) && fields.amount > 0 && fields.description.trim())
    const { amount, description, date, type, categoryId, goalId, card, paymentMethod, fromSavings, payments } = fields
    const updated: Expense = {
        ...original,
        amount,
        description,
        date,
        type,
        categoryId,
        goalId,
        card,
        paymentMethod,
        fromSavings: Boolean(fromSavings),
    }
    if (Array.isArray(payments) && payments.length >= 2) {
        updated.payments = payments
    } else {
        delete updated.payments
    }
    return { ...data, expenses: data.expenses.map(e => e.id === id ? updated : e) }
}

export type ScheduledExpenseItem = NewExpenseInput & {
    date: string
    amount: number
    seriesId: string
    sequence: string
}

export function schedule(expense: NewExpenseInput, mode: ScheduleMode, count: number): ScheduledExpenseItem[] {
    check((mode === 'monthly' || mode === 'installments') && Number.isInteger(count) && count >= 2 && count <= 60)
    const split = mode === 'installments'
    const total = cents(expense.amount)
    check(!expense.maturityId && !expense.goalId && (!split || (expense.card && total >= count)))
    const seriesId = newId()
    return Array.from({ length: count }, (_, i) => {
        const month = shiftMonth(expense.date.slice(0, 7), i)
        const date = [month + expense.date.slice(7), lastDate(month)].sort()[0]
        const amount = split ? (Math.floor(total / count) + Number(i < total % count)) / 100 : expense.amount
        return { ...expense, date, amount, seriesId, sequence: (split ? 'Cuota ' : 'Mes ') + (i + 1) + '/' + count }
    })
}

// Prepare every affected month before writing. Future payments remain pending.
export function saveSchedule(
    db: StorageAdapter,
    snapshot: MonthSnapshot,
    expense: NewExpenseInput,
    mode: ScheduleMode,
    count: number,
): MonthSnapshot {
    const [first, ...future] = schedule(expense, mode, count)
    const changes: Array<[MonthSnapshot, MonthData]> = [[snapshot, register(snapshot.data, first)]]
    for (const item of future) {
        const next = readMonth(db, item.date.slice(0, 7))
        const bill: Maturity = { ...item, id: newId(), service: item.description, status: 'pending' }
        changes.push([next, { ...next.data, maturities: [...next.data.maturities, bill] }])
    }
    const entries: Array<[string, MonthData]> = changes.map(([before, after]) => {
        const key = 'planner-' + before.data.monthKey
        check(db.getItem(key) === before.raw)
        return [key, validateMonth(before.data.monthKey, after)]
    })
    writeEntries(db, entries)
    return { data: entries[0][1], raw: JSON.stringify(entries[0][1]) }
}

export function editMaturity(data: MonthData, id: string, fields: EditMaturityFields): MonthData {
    const original = data.maturities.find(m => m.id === id)
    check(original && original.status === 'pending' && !original.expenseId)
    const service = typeof fields.service === 'string' ? fields.service.trim() : ''
    check(fields.date?.startsWith(data.monthKey + '-') && validDate(fields.date))
    check(money(fields.amount) && fields.amount > 0 && string(service) && string(fields.type))
    const updated: Maturity = {
        ...original,
        service,
        amount: fields.amount,
        date: fields.date,
        type: fields.type,
    }
    return { ...data, maturities: data.maturities.map(m => m.id === id ? updated : m) }
}

export function removeSeriesPending(
    db: StorageAdapter,
    startMonthKey: string,
    seriesId: string,
): { removedCount: number; current: MonthSnapshot | null } {
    check(monthPattern.test('planner-' + startMonthKey) && string(seriesId))
    const keys: string[] = []
    for (let i = 0; i < db.length; i++) {
        const key = db.key(i)
        if (key && monthPattern.test(key) && key.slice(8) >= startMonthKey) keys.push(key)
    }
    keys.sort()
    const entries: Array<[string, MonthData]> = []
    let removedCount = 0
    let current: MonthSnapshot | null = null
    for (const key of keys) {
        const monthKey = key.slice(8)
        const before = readMonth(db, monthKey)
        const kept = before.data.maturities.filter(
            m => !(m.seriesId === seriesId && m.status === 'pending' && !m.expenseId),
        )
        const diff = before.data.maturities.length - kept.length
        if (diff > 0) {
            check(db.getItem(key) === before.raw)
            const nextData = validateMonth(monthKey, { ...before.data, maturities: kept })
            entries.push([key, nextData])
            removedCount += diff
            if (monthKey === startMonthKey) {
                current = { raw: JSON.stringify(nextData), data: nextData }
            }
        }
    }
    if (entries.length) writeEntries(db, entries)
    return { removedCount, current }
}

export interface RenameCardSnapshot extends MonthSnapshot {
    cards: string[]
    cardRaw: string | null
}

export function renameCardInDb(
    db: StorageAdapter,
    snapshot: RenameCardSnapshot,
    oldName: string,
    newName: string,
): { cards: string[]; cardRaw: string; current: MonthSnapshot | null } {
    const trimmed = typeof newName === 'string' ? newName.trim() : ''
    check(string(oldName) && string(trimmed) && !/\d/.test(trimmed))
    check(snapshot.cards.includes(oldName))
    check(trimmed !== oldName)
    check(!snapshot.cards.some(c => c !== oldName && c.toLowerCase() === trimmed.toLowerCase()))
    check(db.getItem('planner-cards') === snapshot.cardRaw)

    const nextCards = validateCards(snapshot.cards.map(c => c === oldName ? trimmed : c))
    const keys: string[] = []
    for (let i = 0; i < db.length; i++) {
        const key = db.key(i)
        if (key && monthPattern.test(key)) keys.push(key)
    }
    const entries: Array<[string, string[] | MonthData]> = [['planner-cards', nextCards]]
    let current: MonthSnapshot | null = null
    for (const key of keys) {
        const monthKey = key.slice(8)
        const before = readMonth(db, monthKey)
        const hasExpense = before.data.expenses.some(e =>
            e.card === oldName || (Array.isArray(e.payments) && e.payments.some(p => p.card === oldName)),
        )
        const hasMaturity = before.data.maturities.some(m => m.card === oldName)
        if (hasExpense || hasMaturity) {
            check(db.getItem(key) === before.raw)
            const nextData = validateMonth(monthKey, {
                ...before.data,
                expenses: before.data.expenses.map(e => {
                    const updated: Expense = e.card === oldName ? { ...e, card: trimmed } : e
                    if (Array.isArray(updated.payments) && updated.payments.some(p => p.card === oldName)) {
                        return {
                            ...updated,
                            payments: updated.payments.map(p => p.card === oldName ? { ...p, card: trimmed } : p),
                        }
                    }
                    return updated
                }),
                maturities: before.data.maturities.map(m => m.card === oldName ? { ...m, card: trimmed } : m),
            })
            entries.push([key, nextData])
            if (monthKey === snapshot.data.monthKey) {
                current = { raw: JSON.stringify(nextData), data: nextData }
            }
        }
    }
    writeEntries(db, entries)
    return { cards: nextCards, cardRaw: JSON.stringify(nextCards), current }
}

export function scheduleMaturities(bill: NewMaturityInput, count: number): Maturity[] {
    const service = typeof bill?.service === 'string' ? bill.service.trim() : ''
    check(Number.isInteger(count) && count >= 2 && count <= 60)
    check(validDate(bill?.date) && money(bill?.amount) && bill.amount > 0 && string(service) && string(bill?.type))
    const seriesId = newId()
    return Array.from({ length: count }, (_, i) => {
        const month = shiftMonth(bill.date.slice(0, 7), i)
        const date = [month + bill.date.slice(7), lastDate(month)].sort()[0]
        return {
            id: newId(),
            service,
            amount: bill.amount,
            type: bill.type,
            date,
            status: 'pending',
            seriesId,
            sequence: 'Mes ' + (i + 1) + '/' + count,
            ...(bill.addedBy ? { addedBy: bill.addedBy } : {}),
        }
    })
}

export function saveMaturitySchedule(
    db: StorageAdapter,
    snapshot: MonthSnapshot,
    bill: NewMaturityInput,
    count: number,
): MonthSnapshot & { count: number } {
    const items = scheduleMaturities(bill, count)
    const changes: Array<[MonthSnapshot, MonthData]> = []
    for (let i = 0; i < items.length; i++) {
        const item = items[i]
        const before = i === 0 ? snapshot : readMonth(db, item.date.slice(0, 7))
        const after: MonthData = { ...before.data, maturities: [...before.data.maturities, item] }
        changes.push([before, after])
    }
    const entries: Array<[string, MonthData]> = changes.map(([before, after]) => {
        const key = 'planner-' + before.data.monthKey
        check(db.getItem(key) === before.raw)
        return [key, validateMonth(before.data.monthKey, after)]
    })
    writeEntries(db, entries)
    return { data: entries[0][1], raw: JSON.stringify(entries[0][1]), count: items.length }
}
