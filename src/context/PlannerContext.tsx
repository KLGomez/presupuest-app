import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type {
    Category,
    EditExpenseFields,
    EditMaturityFields,
    Maturity,
    MonthData,
    NewExpenseInput,
    NewMaturityInput,
    ScheduleMode,
    StorageAdapter,
} from '../types/planner.ts'
import { CATEGORIES } from '../utils/constants.ts'
import { getMonthYearKey } from '../utils/formatters.ts'
import {
    addCardInDb,
    addCategoryInDb,
    copyBudgets,
    editExpense as editExpenseData,
    editMaturity as editMaturityData,
    newId,
    readMonth,
    register,
    removeCardInDb,
    removeCategoryInDb,
    removeExpense,
    removeSeriesPending,
    renameCardInDb,
    saveMaturitySchedule,
    saveMonth,
    saveSchedule,
    updateCategoryInDb,
    validateCards,
    validateCategories,
} from '../utils/planner.ts'
import { useFeedback } from './FeedbackContext'
import {
    PlannerActionsContext,
    PlannerStateContext,
    PlannerUiContext,
} from './plannerContexts.ts'
import type {
    ExpenseFilterType,
    PlannerActionsValue,
    PlannerDb,
    PlannerStateValue,
    PlannerTab,
    PlannerUiValue,
} from './plannerContexts.ts'

type PlannerSnapshot = {
    blocked: boolean
    raw: string | null
    categoryRaw: string | null
    cardRaw: string | null
    categories: Category[]
    cards: string[]
    data: MonthData
}

type ToastFn = (message: string, options?: { tone?: 'info' | 'success' | 'error'; duration?: number }) => number | undefined

export type PlannerProviderProps = {
    children: ReactNode
    db: PlannerDb
    author?: string
}

const BASE_CATEGORY_IDS = new Set(CATEGORIES.map(c => c.id))

function withBaseHousingCategory(list: Category[]): Category[] {
    if (list.some(c => c.id === 'housing' || c.name.trim().toLowerCase() === 'vivienda')) return list
    const housing = CATEGORIES.find(c => c.id === 'housing')
    if (!housing) return list
    const homeIdx = list.findIndex(c => c.id === 'home')
    if (homeIdx === -1) return [...list, housing]
    return [...list.slice(0, homeIdx + 1), housing, ...list.slice(homeIdx + 1)]
}

function load(db: StorageAdapter, monthKey: string): PlannerSnapshot {
    try {
        const categoryRaw = db.getItem('planner-categories')
        const categories =
            categoryRaw === null
                ? CATEGORIES
                : withBaseHousingCategory(validateCategories(JSON.parse(categoryRaw)))
        const cardRaw = db.getItem('planner-cards')
        const cards = cardRaw === null ? [] : validateCards(JSON.parse(cardRaw))
        return { ...readMonth(db, monthKey), blocked: false, categories, cards, categoryRaw, cardRaw }
    } catch {
        return {
            blocked: true,
            raw: null,
            categoryRaw: null,
            cardRaw: null,
            categories: CATEGORIES,
            cards: [],
            data: { monthKey, income: 0, budgets: {}, expenses: [], maturities: [], incomes: [], goals: [] },
        }
    }
}

export const PlannerProvider = ({ children, db, author = '' }: PlannerProviderProps) => {
    const { toast } = useFeedback() as { toast: ToastFn }
    const [snapshot, setSnapshotState] = useState<PlannerSnapshot>(() =>
        load(db, getMonthYearKey(new Date())),
    )
    const snapshotRef = useRef<PlannerSnapshot>(snapshot)
    const applySnapshot = useCallback((next: PlannerSnapshot) => {
        snapshotRef.current = next
        setSnapshotState(next)
    }, [])

    const [calendarDay, setCalendarDay] = useState<number | null>(null)
    const [activeTab, changeTab] = useState<PlannerTab>('dashboard')
    const [expenseToPrefill, setExpenseToPrefill] = useState<Maturity | null>(null)
    const [filterType, setFilterType] = useState<ExpenseFilterType>('all')
    const selectedMonth = snapshot.data.monthKey

    useEffect(() => {
        const unsubscribe = db.subscribe?.((_status, refresh) => {
            if (refresh) applySnapshot(load(db, selectedMonth))
        })
        return () => {
            unsubscribe?.()
        }
    }, [db, selectedMonth, applySnapshot])

    const setActiveTab = useCallback((tab: PlannerTab, day: number | null = null) => {
        setCalendarDay(day)
        changeTab(tab)
    }, [])

    const stateValue = useMemo<PlannerStateValue>(
        () => ({
            db,
            selectedMonth: snapshot.data.monthKey,
            data: snapshot.data,
            categories: snapshot.categories,
            cards: snapshot.cards,
            blocked: snapshot.blocked,
        }),
        [db, snapshot],
    )

    const actionsValue = useMemo<PlannerActionsValue>(() => {
        function setSelectedMonth(month: string): void {
            setCalendarDay(null)
            applySnapshot(load(db, month))
            setFilterType('all')
            setExpenseToPrefill(null)
        }

        function commit(
            change: ((data: MonthData) => MonthData) | null,
            series?: [NewExpenseInput, ScheduleMode, number] | null,
            custom?: ((store: StorageAdapter, snap: PlannerSnapshot) => Partial<PlannerSnapshot>) | null,
        ): boolean {
            const current = snapshotRef.current
            if (current.blocked) return false
            try {
                const saved = custom
                    ? custom(db, current)
                    : series
                        ? saveSchedule(db, current, ...series)
                        : saveMonth(db, current, change!(current.data))
                applySnapshot({ ...current, ...saved })
                return true
            } catch {
                toast(
                    'No se guardó el cambio. Revisá los datos y el espacio disponible. Si modificaste el mes en otra pestaña, recargá la página.',
                    { tone: 'error' },
                )
                return false
            }
        }

        function addOption(kind: 'categories' | 'cards', label: string, color?: string): boolean {
            const current = snapshotRef.current
            if (current.blocked) return false
            const name = label.trim()
            if (kind === 'categories') {
                if (!name || current.categories.some(c => c.name.toLowerCase() === name.toLowerCase())) {
                    toast('Elegí un nombre único.', { tone: 'error' })
                    return false
                }
                try {
                    const result = addCategoryInDb(db, current, name, color ?? '')
                    applySnapshot({ ...current, ...result })
                    return true
                } catch {
                    toast('No se pudo guardar. Revisá el almacenamiento y recargá la página.', { tone: 'error' })
                    return false
                }
            }
            if (!name || current.cards.some(c => c.toLowerCase() === name.toLowerCase())) {
                toast('Elegí un nombre único.', { tone: 'error' })
                return false
            }
            try {
                const result = addCardInDb(db, current, name)
                applySnapshot({ ...current, ...result })
                return true
            } catch {
                toast('No se pudo guardar. Revisá el almacenamiento y recargá la página.', { tone: 'error' })
                return false
            }
        }

        function updateCategory(id: string, name: string, color?: string): boolean {
            const current = snapshotRef.current
            if (current.blocked) return false
            const trimmed = name.trim()
            if (!trimmed || current.categories.some(c => c.id !== id && c.name.toLowerCase() === trimmed.toLowerCase())) {
                toast('Elegí un nombre único.', { tone: 'error' })
                return false
            }
            try {
                const result = updateCategoryInDb(db, current, id, trimmed, color)
                applySnapshot({ ...current, ...result })
                return true
            } catch {
                toast('No se pudo actualizar la categoría. Revisá el almacenamiento y recargá la página.', { tone: 'error' })
                return false
            }
        }

        function removeCategory(id: string): boolean {
            const current = snapshotRef.current
            if (current.blocked) return false
            if (BASE_CATEGORY_IDS.has(id) || current.categories.length <= 1) {
                toast('No se pueden eliminar categorías base.', { tone: 'error' })
                return false
            }
            try {
                const result = removeCategoryInDb(db, current, id, BASE_CATEGORY_IDS)
                applySnapshot({ ...current, ...result })
                return true
            } catch {
                toast('No se pudo eliminar la categoría. Revisá el almacenamiento y recargá la página.', { tone: 'error' })
                return false
            }
        }

        function renameCard(oldName: string, newName: string): boolean {
            const current = snapshotRef.current
            if (current.blocked) return false
            try {
                const result = renameCardInDb(db, current, oldName, newName)
                applySnapshot({
                    ...current,
                    cards: result.cards,
                    cardRaw: result.cardRaw,
                    ...(result.current || {}),
                })
                return true
            } catch {
                toast('No se pudo renombrar la tarjeta. Usá un alias único sin números.', { tone: 'error' })
                return false
            }
        }

        function removeCard(name: string): boolean {
            const current = snapshotRef.current
            if (current.blocked) return false
            try {
                const result = removeCardInDb(db, current, name)
                applySnapshot({ ...current, ...result })
                return true
            } catch {
                toast('No se pudo quitar la tarjeta. Revisá el almacenamiento y recargá la página.', { tone: 'error' })
                return false
            }
        }

        function deleteSeriesPending(seriesId: string): number {
            const current = snapshotRef.current
            if (current.blocked) return 0
            try {
                const result = removeSeriesPending(db, current.data.monthKey, seriesId)
                if (result.current) {
                    applySnapshot({ ...current, ...result.current })
                }
                return result.removedCount
            } catch {
                toast('No se pudo eliminar la serie pendiente. Revisá los meses futuros y recargá la página.', { tone: 'error' })
                return 0
            }
        }

        return {
            setSelectedMonth,
            setActiveTab,
            setCalendarDay,
            setFilterType,
            setExpenseToPrefill,
            addOption,
            updateCategory,
            removeCategory,
            renameCard,
            removeCard,
            copyPrevious: () => commit(data => copyBudgets(db, data)),
            addItem: (key: 'incomes' | 'goals', name: string, amount: number) =>
                commit(data => ({
                    ...data,
                    [key]: [...data[key], { id: newId(), name: name.trim(), amount }],
                })),
            removeItem: (key: 'incomes' | 'goals', id: string) =>
                commit(data => ({
                    ...data,
                    [key]: data[key].filter(item => item.id !== id),
                    expenses:
                        key === 'goals'
                            ? data.expenses.map(e => (e.goalId === id ? { ...e, goalId: '' } : e))
                            : data.expenses,
                })),
            editExpense: (id: string, fields: EditExpenseFields) => commit(data => editExpenseData(data, id, fields)),
            editMaturity: (id: string, fields: EditMaturityFields) => commit(data => editMaturityData(data, id, fields)),
            deleteSeriesPending,
            updateIncome: (amount: number | string) => commit(data => ({ ...data, income: Number(amount) })),
            updateBudget: (id: string, amount: number | string) =>
                commit(data => ({
                    ...data,
                    budgets:
                        amount === ''
                            ? Object.fromEntries(Object.entries(data.budgets).filter(([key]) => key !== id))
                            : { ...data.budgets, [id]: Number(amount) },
                })),
            addExpense: (expense: NewExpenseInput, mode?: 'once' | ScheduleMode, count?: number) => {
                const payload = author ? { ...expense, addedBy: author } : expense
                return mode && mode !== 'once'
                    ? commit(null, [payload, mode, count!])
                    : commit(data => register(data, payload))
            },
            deleteExpense: (id: string) => commit(data => removeExpense(data, id)),
            addMaturity: (bill: NewMaturityInput, count = 1) => {
                const payload = { ...bill, ...(author ? { addedBy: author } : {}) }
                const repeatCount = Number(count)
                if (Number.isInteger(repeatCount) && repeatCount > 1) {
                    return commit(null, null, (store, snap) => {
                        const saved = saveMaturitySchedule(store, snap, payload, repeatCount)
                        return { data: saved.data, raw: saved.raw }
                    })
                }
                return commit(data => ({
                    ...data,
                    maturities: [...data.maturities, { ...payload, id: newId(), status: 'pending' }],
                }))
            },
            // Only unlinked historical payments may be reopened manually.
            reopenMaturity: (id: string) =>
                commit(data => ({
                    ...data,
                    maturities: data.maturities.map(m => (m.id === id && !m.expenseId ? { ...m, status: 'pending' } : m)),
                })),
            deleteMaturity: (id: string) =>
                commit(data => ({
                    ...data,
                    maturities: data.maturities.filter(m => m.id !== id || Boolean(m.expenseId)),
                })),
        }
    }, [db, author, toast, applySnapshot, setActiveTab])

    const uiValue = useMemo<PlannerUiValue>(
        () => ({
            activeTab,
            setActiveTab,
            calendarDay,
            setCalendarDay,
            filterType,
            setFilterType,
            expenseToPrefill,
            setExpenseToPrefill,
        }),
        [activeTab, setActiveTab, calendarDay, filterType, expenseToPrefill],
    )

    return (
        <PlannerStateContext.Provider value={stateValue}>
            <PlannerActionsContext.Provider value={actionsValue}>
                <PlannerUiContext.Provider value={uiValue}>
                    {children}
                </PlannerUiContext.Provider>
            </PlannerActionsContext.Provider>
        </PlannerStateContext.Provider>
    )
}

// eslint-disable-next-line react-refresh/only-export-components
export { usePlanner, usePlannerState, usePlannerActions, usePlannerUi } from './plannerContexts.ts'
