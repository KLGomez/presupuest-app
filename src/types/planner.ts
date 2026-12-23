export type ExpenseTypeId = 'need' | 'want' | 'savings' | 'debt'

export type PaymentMethodId =
    | 'cash'
    | 'transfer'
    | 'qr'
    | 'debit'
    | 'credit'
    | 'auto_debit'
    | 'savings'
    | 'other'

export interface PaymentSplit {
    method: PaymentMethodId | '' | (string & {})
    card?: string
    amount: number
}

export interface Expense {
    id: string
    description: string
    amount: number
    date: string
    categoryId: string
    type: ExpenseTypeId
    paymentMethod?: PaymentMethodId | '' | (string & {})
    card?: string
    fromSavings?: boolean
    payments?: PaymentSplit[]
    goalId?: string
    maturityId?: string
    seriesId?: string
    sequence?: string
    addedBy?: string
}

export type NewExpenseInput = Omit<Expense, 'id'>

export interface EditExpenseFields {
    amount: number
    description: string
    date: string
    type: ExpenseTypeId
    categoryId: string
    goalId?: string
    card?: string
    paymentMethod?: PaymentMethodId | '' | (string & {})
    fromSavings?: boolean
    payments?: PaymentSplit[]
}

export type MaturityStatus = 'pending' | 'paid'

export interface Maturity {
    id: string
    service: string
    amount: number
    date: string
    type: ExpenseTypeId
    status: MaturityStatus
    expenseId?: string
    categoryId?: string
    description?: string
    paymentMethod?: PaymentMethodId | '' | (string & {})
    card?: string
    fromSavings?: boolean
    payments?: PaymentSplit[]
    goalId?: string
    seriesId?: string
    sequence?: string
    addedBy?: string
}

export type NewMaturityInput = Omit<Maturity, 'id' | 'status' | 'expenseId'>

export interface EditMaturityFields {
    service: string
    amount: number
    date: string
    type: ExpenseTypeId
}

export interface IncomeItem {
    id: string
    name: string
    amount: number
    addedBy?: string
}

export interface GoalItem {
    id: string
    name: string
    amount: number
    addedBy?: string
}

export interface Category {
    id: string
    name: string
    color: string
}

export type CategoryCatalogSnapshot = {
    categories: Category[]
    categoryRaw: string | null
}

export type CardCatalogSnapshot = {
    cards: string[]
    cardRaw: string | null
}

export type CategoryCatalogResult = {
    categories: Category[]
    categoryRaw: string
}

export type CardCatalogResult = {
    cards: string[]
    cardRaw: string
}

export interface MonthData {
    monthKey: string
    income: number
    budgets: Record<string, number>
    expenses: Expense[]
    maturities: Maturity[]
    incomes: IncomeItem[]
    goals: GoalItem[]
}

export interface MonthSnapshot {
    raw: string | null
    data: MonthData
}

export type PlannerEntries = Record<string, MonthData | Category[] | string[]>

export interface PlannerBackup {
    version: 1
    entries: PlannerEntries
}

export type ScheduleMode = 'monthly' | 'installments'

export interface TotalsSummary {
    totalExpensesAll: number
    totalBudgeted: number
    difference: number
}

export interface BalancesSummary {
    income: number
    available: number
    pending: number
    projected: number
    fromSavings: number
}

export interface StorageAdapter {
    readonly length: number
    key(index: number): string | null
    getItem(key: string): string | null
    setItem(key: string, value: string): void
    removeItem(key: string): void
}

export type SyncStatusCode = 'synced' | 'pending' | 'conflict' | 'no_access' | 'error'

export interface SyncConflictDetail {
    key: string
    label: string
    reason: string
}

export type SyncListener = (status: string, refresh: boolean, code: SyncStatusCode) => void

export interface SpaceStorageAdapter extends StorageAdapter {
    readonly dirty: boolean
    readonly revision: number
    readonly payload: PlannerBackup
    readonly statusCode: SyncStatusCode
    readonly conflicts: readonly SyncConflictDetail[]
    readonly recoveredCorruptDraft: boolean
    subscribe(fn: SyncListener): () => boolean
    replace(copy: PlannerBackup): void
    sync(api: SpaceSyncApi, resolve?: 'remote' | 'local'): Promise<void>
}

export interface SpaceSyncChanges {
    upserts: PlannerEntries
    deletes: string[]
}

export type SpaceDeltaReadResult =
    | {
        id: string
        revision: number
        members: string[]
        owner_id?: string
        kind?: 'personal' | 'family'
        unchanged: true
    }
    | {
        id: string
        revision: number
        members: string[]
        owner_id?: string
        kind?: 'personal' | 'family'
        unchanged: false
        full: true
        entries: PlannerEntries
    }
    | {
        id: string
        revision: number
        members: string[]
        owner_id?: string
        kind?: 'personal' | 'family'
        unchanged: false
        full: false
        entries: PlannerEntries
        all_keys: string[]
    }

export interface SpaceSyncApi {
    read(
        id: string,
        revision: number,
    ): Promise<{ id: string; revision: number; members: string[]; payload?: PlannerBackup } | null>
    update(
        id: string,
        revision: number,
        fields: { payload?: PlannerBackup; members?: string[] },
    ): Promise<{ revision: number } | null>
    readDelta?(id: string, sinceRevision: number): Promise<SpaceDeltaReadResult | null>
    syncEntries?(id: string, revision: number, changes: SpaceSyncChanges): Promise<{ revision: number } | null>
    replaceEntries?(id: string, revision: number, entries: PlannerEntries): Promise<{ revision: number } | null>
}
