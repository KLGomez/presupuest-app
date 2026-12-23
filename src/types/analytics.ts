import type { ExpenseTypeId, MonthData, PaymentMethodId, ScheduleMode } from './planner.ts'

export type MetricKey = 'income' | 'spending' | 'savings' | 'available' | 'pending' | 'budget'

export interface MonthSummary {
    income: number
    spending: number
    savings: number
    available: number
    pending: number
    projected: number
    fromSavings: number
    extra: number
    closing: number
    budget: number
}

export type AnnualMonthEntry =
    | ({ key: string; data: MonthData; state?: undefined } & MonthSummary)
    | { key: string; data?: undefined; state: 'Sin datos' | 'Error de lectura' }

export interface CategoryBreakdown {
    name: string
    budget: number
    amount: number
    share: number
}

export type ReportMovementRow = [string, string, string, string, string, string, number]

export interface AnnualReport {
    year: string
    months: AnnualMonthEntry[]
    current: AnnualMonthEntry | undefined
    previous: AnnualMonthEntry
    recorded: Array<{ key: string; data: MonthData } & MonthSummary>
    total: Record<MetricKey, number>
    distribution: CategoryBreakdown[]
    movements: ReportMovementRow[]
    currentKey: string
}

export type ReportCellValue = string | number

export interface ReportTable {
    name: string
    headers: string[]
    numeric: number
    rows: ReportCellValue[][]
}

export type InsightSeverity = 'alert' | 'warning' | 'info' | 'positive'

export interface BiInsight {
    id: string
    severity: InsightSeverity
    title: string
    detail: string
}

export interface BiHealthPillar {
    id: 'savings' | 'cashflow' | 'budget' | 'commitments'
    label: string
    score: number
    max: number
    detail: string
}

export interface BiHealth {
    score: number | null
    grade: 'Excelente' | 'Saludable' | 'Atención' | 'Crítico' | 'Sin datos'
    savingsRate?: number
    committedRatio?: number
    exceededCategories?: number
    pillars: BiHealthPillar[]
}

export interface BiCurrentSnapshot {
    key: string
    hasData: boolean
    state: 'ok' | 'Sin datos' | 'Error de lectura'
    income: number
    spending: number
    savings: number
    available: number
    pending: number
    projected: number
    fromSavings?: number
    extra: number
    closing: number
    budget: number
}

export interface BiHistoryEntry {
    key: string
    income: number
    spending: number
    savings: number
    available: number
    pending: number
    projected: number
}

export interface BiPace {
    prevMonthKey: string
    momSpendingDelta: number | null
    momSpendingPct: number | null
    avg3mSpending: number | null
    vsAvg3mPct: number | null
    dailyVariableAvg: number
    daysElapsed: number
    daysInMonth: number
    historyMonthsCount: number
}

export interface BiFutureMonthEntry {
    key: string
    state: 'ok' | 'Sin datos' | 'Error de lectura'
    total: number
    installmentsTotal: number
    otherTotal: number
    count: number
    byCard: Array<{ name: string; amount: number; count: number }>
}

export interface BiFutureCommitments {
    months: BiFutureMonthEntry[]
    totalNext6Months: number
    peakMonth: { key: string; total: number; count: number } | null
    endingSoon: Array<{
        service: string
        card: string
        finalMonth: string
        amount: number
        sequence: string
    }>
}

export interface BiHabits {
    byPaymentMethod: Array<{ label: string; amount: number; count: number; share: number }>
    byWeekday: Array<{
        id: number
        label: string
        short: string
        amount: number
        count: number
        share: number
    }>
    peakDay: { id: number; label: string; amount: number; count: number } | null
    topConcepts: Array<{ label: string; amount: number; count: number; avgTicket: number }>
    smallExpenses: { threshold: number; count: number; total: number; share: number }
    byAuthor: Array<{ name: string; amount: number; count: number; share: number }>
}

export interface BiSnapshot {
    selectedMonth: string
    current: BiCurrentSnapshot
    history: BiHistoryEntry[]
    pace: BiPace
    health: BiHealth
    futureCommitments: BiFutureCommitments
    habits: BiHabits
    insights: BiInsight[]
}

export interface WhatIfInput {
    amount?: number | string
    installments?: number | string
    monthlySavingsDelta?: number | string
}

export interface WhatIfResult {
    monthlyInstallment: number
    totalAdded: number
    months: Array<{
        key: string
        baseBalance: number
        extraCost: number
        newBalance: number
    }>
    negativeMonths: number
    minBalance: number
    verdict: 'Viable' | 'Ajustado' | 'Riesgo de déficit'
}

export interface AiDiagnosisPayload {
    month: string
    current: BiCurrentSnapshot
    pace: BiPace
    health: BiHealth
    futureCommitments: {
        totalNext6Months: number
        peakMonth: BiFutureCommitments['peakMonth']
        endingSoon: BiFutureCommitments['endingSoon']
        months: Array<{
            key: string
            total: number
            installmentsTotal: number
            otherTotal: number
        }>
    }
    habits: {
        byPaymentMethod: BiHabits['byPaymentMethod']
        peakDay: BiHabits['peakDay']
        topConcepts: BiHabits['topConcepts']
        smallExpenses: BiHabits['smallExpenses'] | null
        byAuthor: BiHabits['byAuthor']
    }
    insights: Array<{
        severity: InsightSeverity
        title: string
        detail: string
    }>
    categoriesCount: number
}

export interface AiDiagnosisResult {
    summary: string
    highlights?: string[]
    warnings?: string[]
    actions?: string[]
    [key: string]: unknown
}

export interface AiQuota {
    used?: number
    limit?: number
    remaining?: number
    resetAt?: string
    [key: string]: unknown
}

export interface CachedDiagnosis {
    fingerprint: string
    data: AiDiagnosisResult
    quota: AiQuota | null
    savedAt: string
}

export interface ParsedExpenseRaw {
    description?: string
    amount?: number | string
    date?: string
    categoryId?: string
    type?: string
    paymentMethod?: string
    card?: string
    fromSavings?: boolean
    mode?: string
    installments?: number | string
    confidence?: string
    notes?: string
}

export interface ParsedExpenseResult {
    formPatch: {
        description: string
        amount: string
        date: string
        categoryId: string
        type: ExpenseTypeId
        paymentMethod: PaymentMethodId | ''
        card: string
        fromSavings: boolean
    }
    mode: 'once' | ScheduleMode
    count: string
    confidence: string
    note: string
}
