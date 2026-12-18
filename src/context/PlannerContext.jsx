import { createContext, useEffect, useState, useContext } from 'react'
import { CATEGORIES } from '../utils/constants'
import { getMonthYearKey } from '../utils/formatters'
import { copyBudgets, editExpense, validateCards, saveSchedule, newId, readMonth, saveMonth, register, removeExpense, validateCategories } from '../utils/planner'

const PlannerContext = createContext()

function load(db,monthKey) {
    try {
        const raw = db.getItem('planner-categories')
        const categories = raw === null ? CATEGORIES : validateCategories(JSON.parse(raw))
        const cardRaw = db.getItem('planner-cards')
        const cards = cardRaw === null ? [] : validateCards(JSON.parse(cardRaw))
        return {...readMonth(db, monthKey), categories, cards, categoryRaw:raw, cardRaw}
    } catch {
        return {blocked:true, categories:CATEGORIES, data:{monthKey,income:0,budgets:{},expenses:[],maturities:[]}}
    }
}

export const PlannerProvider = ({ children, db, author = '' }) => {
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

    function commit(change, series) {
        if (snapshot.blocked) return false
        try {
            const saved = series ? saveSchedule(db, snapshot, ...series) : saveMonth(db, snapshot, change(snapshot.data))
            setSnapshot({...snapshot, ...saved})
            return true
        } catch {
            window.alert('No se guardó el cambio. Revisá los datos y el espacio disponible. Si modificaste el mes en otra pestaña, recargá la página.')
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
            window.alert('Elegí un nombre único.')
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
            window.alert('No se pudo guardar. Revisá el almacenamiento y recargá la página.')
            return false
        }
    }

    const value = {
        db, cards:snapshot.cards, addOption,
        copyPrevious: () => commit(data => copyBudgets(db, data)),
        addItem: (key, name, amount) => commit(data => ({
            ...data, [key]:[...data[key], {id:newId(), name:name.trim(), amount}]
        })),
        removeItem: (key, id) => commit(data => ({
            ...data, [key]:data[key].filter(item => item.id !== id),
            expenses:key === 'goals' ? data.expenses.map(e => e.goalId === id ? {...e, goalId:''} : e) : data.expenses
        })),
        editExpense: (id, fields) => commit(data => editExpense(data,id,fields)),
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
        addMaturity: bill => commit(data => ({
            ...data, maturities:[...data.maturities, {...bill, ...(author ? {addedBy: author} : {}), id:newId(), status:'pending'}]
        })),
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
