import { createContext, useContext, useMemo } from 'react'
import type {
    Category,
    EditExpenseFields,
    EditMaturityFields,
    ExpenseTypeId,
    Maturity,
    MonthData,
    NewExpenseInput,
    NewMaturityInput,
    ScheduleMode,
    SpaceStorageAdapter,
    StorageAdapter,
} from '../types/planner.ts'

export type PlannerTab = 'dashboard' | 'planning' | 'calendar' | 'reports'

export type ExpenseFilterType = 'all' | ExpenseTypeId

export type PlannerDb = StorageAdapter & {
    subscribe?: SpaceStorageAdapter['subscribe']
}

export type PlannerStateValue = {
    db: PlannerDb
    selectedMonth: string
    data: MonthData
    categories: Category[]
    cards: string[]
    blocked: boolean
}

export type PlannerActionsValue = {
    setSelectedMonth: (month: string) => void
    setActiveTab: (tab: PlannerTab, day?: number | null) => void
    setCalendarDay: (day: number | null) => void
    setFilterType: (filter: ExpenseFilterType) => void
    setExpenseToPrefill: (maturity: Maturity | null) => void
    addOption: (kind: 'categories' | 'cards', label: string, color?: string) => boolean
    updateCategory: (id: string, name: string, color?: string) => boolean
    removeCategory: (id: string) => boolean
    renameCard: (oldName: string, newName: string) => boolean
    removeCard: (name: string) => boolean
    copyPrevious: () => boolean
    addItem: (key: 'incomes' | 'goals', name: string, amount: number) => boolean
    removeItem: (key: 'incomes' | 'goals', id: string) => boolean
    editExpense: (id: string, fields: EditExpenseFields) => boolean
    editMaturity: (id: string, fields: EditMaturityFields) => boolean
    deleteSeriesPending: (seriesId: string) => number
    updateIncome: (amount: number | string) => boolean
    updateBudget: (id: string, amount: number | string) => boolean
    addExpense: (expense: NewExpenseInput, mode?: 'once' | ScheduleMode, count?: number) => boolean
    deleteExpense: (id: string) => boolean
    addMaturity: (bill: NewMaturityInput, count?: number) => boolean
    reopenMaturity: (id: string) => boolean
    deleteMaturity: (id: string) => boolean
}

export type PlannerUiValue = {
    activeTab: PlannerTab
    setActiveTab: (tab: PlannerTab, day?: number | null) => void
    calendarDay: number | null
    setCalendarDay: (day: number | null) => void
    filterType: ExpenseFilterType
    setFilterType: (filter: ExpenseFilterType) => void
    expenseToPrefill: Maturity | null
    setExpenseToPrefill: (maturity: Maturity | null) => void
}

export type PlannerContextValue = PlannerStateValue & PlannerActionsValue & PlannerUiValue

export const PlannerStateContext = createContext<PlannerStateValue | undefined>(undefined)
export const PlannerActionsContext = createContext<PlannerActionsValue | undefined>(undefined)
export const PlannerUiContext = createContext<PlannerUiValue | undefined>(undefined)

export function usePlannerState(): PlannerStateValue {
    const context = useContext(PlannerStateContext)
    if (!context) {
        throw new Error('usePlannerState debe ser usado dentro de un PlannerProvider')
    }
    return context
}

export function usePlannerActions(): PlannerActionsValue {
    const context = useContext(PlannerActionsContext)
    if (!context) {
        throw new Error('usePlannerActions debe ser usado dentro de un PlannerProvider')
    }
    return context
}

export function usePlannerUi(): PlannerUiValue {
    const context = useContext(PlannerUiContext)
    if (!context) {
        throw new Error('usePlannerUi debe ser usado dentro de un PlannerProvider')
    }
    return context
}

export function usePlanner(): PlannerContextValue {
    const state = usePlannerState()
    const actions = usePlannerActions()
    const ui = usePlannerUi()
    return useMemo(() => ({ ...state, ...actions, ...ui }), [state, actions, ui])
}
