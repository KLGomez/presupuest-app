import { createContext, useEffect, useState, useContext } from 'react'
import { CATEGORIES } from '../utils/constants'
import { getMonthYearKey } from '../utils/formatters'
import { copyBudgets, editExpense, editMaturity as editMaturityData, validateCards, saveMaturitySchedule, saveSchedule, newId, readMonth, saveMonth, register, removeExpense, removeSeriesPending, renameCardInDb, validateCategories } from '../utils/planner'
import { useFeedback } from './FeedbackContext'

const PlannerContext = createContext()

function withBaseHousingCategory(list) {
    if (list.some(c => c.id === 'housing' || c.name.trim().toLowerCase() === 'vivienda')) return list
    const housing = CATEGORIES.find(c => c.id === 'housing')
    if (!housing) return list
    const homeIdx = list.findIndex(c => c.id === 'home')
    if (homeIdx === -1) return [...list, housing]
    return [...list.slice(0, homeIdx + 1), housing, ...list.slice(homeIdx + 1)]
}

function load(db,monthKey) {
    try {
        const raw = db.getItem('planner-categories')
        const categories = raw === null ? CATEGORIES : withBaseHousingCategory(validateCategories(JSON.parse(raw)))
        const cardRaw = db.getItem('planner-cards')
        const cards = cardRaw === null ? [] : validateCards(JSON.parse(cardRaw))
        return {...readMonth(db, monthKey), categories, cards, categoryRaw:raw, cardRaw}
    } catch {
        return {blocked:true, categories:CATEGORIES, data:{monthKey,income:0,budgets:{},expenses:[],maturities:[]}}
    }
}

export const PlannerProvider = ({ children, db, author = '' }) => {
    const { toast } = useFeedback()
    const [snapshot, setSnapshot] = useState(() => load(db,getMonthYearKey(new Date())))
    const [calendarDay, setCalendarDay] = useState(null)
    const [activeTab, changeTab] = useState('dashboard')
    const [expenseToPrefill, setExpenseToPrefill] = useState(null)
    const [filterType, setFilterType] = useState('all')
    const selectedMonth = snapshot.data.monthKey

    useEffect(() => db.subscribe?.((status, refresh) => {
        if (refresh) setSnapshot(load(db, selectedMonth))
    }), [db, selectedMonth])

    function setActiveTab(tab, day=null) {
        setCalendarDay(day)
        changeTab(tab)
    }
    function setSelectedMonth(month) {
        setCalendarDay(null)
        setSnapshot(load(db,month))
        setFilterType('all')
        setExpenseToPrefill(null)
    }

    function commit(change, series, custom) {
        if (snapshot.blocked) return false
        try {
            const saved = custom
                ? custom(db, snapshot)
                : series
                    ? saveSchedule(db, snapshot, ...series)
                    : saveMonth(db, snapshot, change(snapshot.data))
            setSnapshot({...snapshot, ...saved})
            return true
        } catch {
            toast('No se guardó el cambio. Revisá los datos y el espacio disponible. Si modificaste el mes en otra pestaña, recargá la página.', { tone: 'error' })
            return false
        }
    }

    function addOption(kind, label, color) {
        const category = kind === 'categories'
        const rawKey = category ? 'categoryRaw' : 'cardRaw'
        const key = 'planner-' + kind
        const name = label.trim()
        const options = snapshot[kind]
        if (!name || options.some(o => (category ? o.name : o).toLowerCase() === name.toLowerCase())) {
            toast('Elegí un nombre único.', { tone: 'error' })
            return false
        }
        const next = [...options, category ? {id:newId(), name, color} : name]
        try {
            if (db.getItem(key) !== snapshot[rawKey]) throw new Error()
            const raw = JSON.stringify(next)
            db.setItem(key, raw)
            setSnapshot({...snapshot, [kind]:next, [rawKey]:raw})
            return true
        } catch {
            toast('No se pudo guardar. Revisá el almacenamiento y recargá la página.', { tone: 'error' })
            return false
        }
    }

    function updateCategory(id, name, color) {
        if (snapshot.blocked) return false
        const trimmed = name.trim()
        if (!trimmed || snapshot.categories.some(c => c.id !== id && c.name.toLowerCase() === trimmed.toLowerCase())) {
            toast('Elegí un nombre único.', { tone: 'error' })
            return false
        }
        const next = snapshot.categories.map(c => c.id === id ? { ...c, name: trimmed, color: color || c.color } : c)
        try {
            if (db.getItem('planner-categories') !== snapshot.categoryRaw) throw new Error()
            const raw = JSON.stringify(next)
            db.setItem('planner-categories', raw)
            setSnapshot({ ...snapshot, categories: next, categoryRaw: raw })
            return true
        } catch {
            toast('No se pudo actualizar la categoría. Revisá el almacenamiento y recargá la página.', { tone: 'error' })
            return false
        }
    }

    function removeCategory(id) {
        if (snapshot.blocked) return false
        if (CATEGORIES.some(c => c.id === id) || snapshot.categories.length <= 1) {
            toast('No se pueden eliminar categorías base.', { tone: 'error' })
            return false
        }
        const next = snapshot.categories.filter(c => c.id !== id)
        try {
            if (db.getItem('planner-categories') !== snapshot.categoryRaw) throw new Error()
            const raw = JSON.stringify(next)
            db.setItem('planner-categories', raw)
            setSnapshot({ ...snapshot, categories: next, categoryRaw: raw })
            return true
        } catch {
            toast('No se pudo eliminar la categoría. Revisá el almacenamiento y recargá la página.', { tone: 'error' })
            return false
        }
    }

    function renameCard(oldName, newName) {
        if (snapshot.blocked) return false
        try {
            const result = renameCardInDb(db, snapshot, oldName, newName)
            setSnapshot({
                ...snapshot,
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

    function removeCard(name) {
        if (snapshot.blocked) return false
        const next = snapshot.cards.filter(c => c !== name)
        try {
            if (db.getItem('planner-cards') !== snapshot.cardRaw) throw new Error()
            const raw = JSON.stringify(next)
            db.setItem('planner-cards', raw)
            setSnapshot({ ...snapshot, cards: next, cardRaw: raw })
            return true
        } catch {
            toast('No se pudo quitar la tarjeta. Revisá el almacenamiento y recargá la página.', { tone: 'error' })
            return false
        }
    }

    function deleteSeriesPending(seriesId) {
        if (snapshot.blocked) return 0
        try {
            const result = removeSeriesPending(db, selectedMonth, seriesId)
            if (result.current) {
                setSnapshot({ ...snapshot, ...result.current })
            }
            return result.removedCount
        } catch {
            toast('No se pudo eliminar la serie pendiente. Revisá los meses futuros y recargá la página.', { tone: 'error' })
            return 0
        }
    }

    const value = {
        db, cards:snapshot.cards, addOption, updateCategory, removeCategory, renameCard, removeCard,
        copyPrevious: () => commit(data => copyBudgets(db, data)),
        addItem: (key, name, amount) => commit(data => ({
            ...data, [key]:[...data[key], {id:newId(), name:name.trim(), amount}]
        })),
        removeItem: (key, id) => commit(data => ({
            ...data, [key]:data[key].filter(item => item.id !== id),
            expenses:key === 'goals' ? data.expenses.map(e => e.goalId === id ? {...e, goalId:''} : e) : data.expenses
        })),
        editExpense: (id, fields) => commit(data => editExpense(data,id,fields)),
        editMaturity: (id, fields) => commit(data => editMaturityData(data, id, fields)),
        deleteSeriesPending,
        selectedMonth, setSelectedMonth, categories:snapshot.categories, blocked:snapshot.blocked,
        data:{...snapshot.data, filterType}, setFilterType,
        activeTab, setActiveTab, calendarDay, setCalendarDay, expenseToPrefill, setExpenseToPrefill,
        updateIncome: amount => commit(data => ({...data, income:Number(amount)})),
        updateBudget: (id, amount) => commit(data => ({
            ...data, budgets:amount === '' ? Object.fromEntries(Object.entries(data.budgets).filter(([key]) => key !== id))
                : {...data.budgets, [id]:Number(amount)}
        })),
        addExpense: (expense, mode, count) => {
            const payload = author ? {...expense, addedBy: author} : expense
            return mode && mode !== 'once'
                ? commit(null, [payload, mode, count])
                : commit(data => register(data, payload))
        },
        deleteExpense: id => commit(data => removeExpense(data, id)),
        addMaturity: (bill, count = 1) => {
            const payload = { ...bill, ...(author ? { addedBy: author } : {}) }
            const repeatCount = Number(count)
            if (Number.isInteger(repeatCount) && repeatCount > 1) {
                return commit(null, null, (store, snap) => {
                    const saved = saveMaturitySchedule(store, snap, payload, repeatCount)
                    return { data: saved.data, raw: saved.raw }
                })
            }
            return commit(data => ({
                ...data, maturities: [...data.maturities, { ...payload, id: newId(), status: 'pending' }]
            }))
        },
        // Only unlinked historical payments may be reopened manually.
        reopenMaturity: id => commit(data => ({
            ...data, maturities:data.maturities.map(m => m.id === id && !m.expenseId ? {...m,status:'pending'} : m)
        })),
        deleteMaturity: id => commit(data => ({
            ...data, maturities:data.maturities.filter(m => m.id !== id || m.expenseId)
        }))
    }
    return <PlannerContext.Provider value={value}>{children}</PlannerContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export const usePlanner = () => useContext(PlannerContext)
