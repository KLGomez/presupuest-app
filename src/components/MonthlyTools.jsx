import { useState } from 'react'
import { usePlannerActions, usePlannerState } from '../context/PlannerContext'
import { useFeedback } from '../context/FeedbackContext'
import { CATEGORIES } from '../utils/constants'
import { formatCurrency } from '../utils/formatters'
import { balances, cardPortion, savingsPortion, sumAmounts } from '../utils/planner'

const BASE_CATEGORY_IDS = new Set(CATEGORIES.map(c => c.id))

function EntryForm({kind, label}) {
    const {addItem, addOption} = usePlannerActions()
    const monthly = kind === 'incomes' || kind === 'goals'
    function submit(event) {
        event.preventDefault()
        const form = event.currentTarget
        const fields = new FormData(form)
        const name = fields.get('name').trim()
        if (!name) return
        const ok = monthly ? addItem(kind, name, Number(fields.get('amount')))
            : addOption(kind, name, fields.get('color'))
        if (ok) form.reset()
    }
    return <form onSubmit={submit} className="flex flex-wrap items-center gap-2 mt-3">
        <input className="planner-input flex-1 min-w-28" name="name" required maxLength={40}
            aria-label={label} placeholder={label} pattern={kind === 'cards' ? '[^0-9]*' : '.*'}
            title={kind === 'cards' ? 'Solo alias sin números' : label} />
        {monthly && <input className="planner-input w-28" name="amount" type="number" min="0.01" step="0.01" required placeholder="Monto" aria-label={'Monto de ' + label} />}
        {kind === 'categories' && <input type="color" aria-label="Color de categoría" name="color" defaultValue="#087965" />}
        <button className="p-2 text-indigo-600 dark:text-indigo-300 font-bold">Agregar</button>
    </form>
}

export default function MonthlyTools() {
    const {data, cards, categories} = usePlannerState()
    const {removeItem, renameCard, removeCard, updateCategory, removeCategory} = usePlannerActions()
    const {confirm, toast} = useFeedback()
    const [editingCard, setEditingCard] = useState(null)
    const [cardDraft, setCardDraft] = useState('')
    const [editingCatId, setEditingCatId] = useState(null)
    const [catDraft, setCatDraft] = useState({ name: '', color: '#087965' })

    const submitCardRename = (event, oldName) => {
        event.preventDefault()
        const next = cardDraft.trim()
        if (!next) return
        if (next === oldName) {
            setEditingCard(null)
            return
        }
        if (renameCard(oldName, next)) {
            setEditingCard(null)
            toast('Tarjeta renombrada.', { tone: 'success' })
        }
    }

    const submitCategoryEdit = (event, id) => {
        event.preventDefault()
        if (!catDraft.name.trim()) return
        if (updateCategory(id, catDraft.name, catDraft.color)) {
            setEditingCatId(null)
            toast('Categoría actualizada.', { tone: 'success' })
        }
    }

    return <section className="space-y-3 mb-6 font-sans text-sm">
        <p className="font-bold">Ingresos del mes · {formatCurrency(balances(data).income)}</p>
        {['incomes','goals'].map(kind => {
            const goal = kind === 'goals'
            return <details key={kind} className="planner-details">
                <summary>{goal ? 'Metas de ahorro' : 'Otros ingresos'} ({data[kind].length})</summary>
                {goal && <p className="mt-2">Elegí la meta al registrar un gasto de tipo Ahorro este mes.</p>}
                {data[kind].map(item => {
                    const saved = goal
                        ? Math.round((
                            sumAmounts(data.expenses.filter(e => e.type === 'savings' && e.goalId === item.id))
                            - data.expenses
                                .filter(e => e.type !== 'savings' && e.goalId === item.id)
                                .reduce((sum, e) => sum + savingsPortion(e), 0)
                        ) * 100) / 100
                        : 0
                    return <div key={item.id} className="my-2">
                        <div className="flex justify-between items-center gap-2">
                            <span className="break-all">{item.name} · {goal && formatCurrency(saved) + ' de '}{formatCurrency(item.amount)}</span>
                            <button className="p-2 text-red-500" onClick={async () => {
                                const ok = await confirm({
                                    title: goal ? 'Eliminar meta' : 'Eliminar ingreso',
                                    message: goal ? '¿Eliminar meta? Los aportes seguirán registrados.' : '¿Eliminar ingreso?',
                                    confirmLabel: 'Eliminar',
                                    tone: 'danger',
                                })
                                if (ok) removeItem(kind, item.id)
                            }}>Quitar</button>
                        </div>
                        {goal && <progress className="w-full accent-emerald-500" aria-label={item.name} value={Math.max(0, saved)} max={item.amount} />}
                    </div>
                })}
                <EntryForm kind={kind} label={goal ? 'Nombre de la meta' : 'Fuente del ingreso'} />
            </details>
        })}
        <details className="planner-details">
            <summary>Tarjetas de crédito ({cards.length})</summary>
            <p className="mt-2">Usá solo un alias, sin números. Los importes corresponden al mes seleccionado.</p>
            {cards.map(card => (
                <div key={card} className="mt-2.5">
                    {editingCard === card ? (
                        <form onSubmit={e => submitCardRename(e, card)} className="flex flex-wrap items-center gap-2">
                            <input
                                className="planner-input flex-1 min-w-28"
                                value={cardDraft}
                                onChange={e => setCardDraft(e.target.value)}
                                required
                                maxLength={40}
                                pattern="[^0-9]*"
                                title="Solo alias sin números"
                                aria-label="Nuevo alias de tarjeta"
                                autoFocus
                            />
                            <button type="submit" className="text-indigo-600 dark:text-indigo-300 font-bold px-2 py-1">Guardar</button>
                            <button type="button" className="text-slate-500 dark:text-slate-400 font-semibold px-2 py-1" onClick={() => setEditingCard(null)}>Cancelar</button>
                        </form>
                    ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="break-words min-w-0">
                                <b>{card}</b> · Registrado {formatCurrency(data.expenses.reduce((sum, e) => sum + Math.round(cardPortion(e, card) * 100), 0) / 100)} · Pendiente {formatCurrency(sumAmounts(data.maturities.filter(m => m.card === card && m.status === 'pending')))}
                            </p>
                            <div className="flex items-center gap-2 shrink-0">
                                <button
                                    type="button"
                                    className="text-xs font-bold text-indigo-600 dark:text-indigo-300 underline py-1 px-1"
                                    onClick={() => { setEditingCard(card); setCardDraft(card) }}
                                >
                                    Editar
                                </button>
                                <button
                                    type="button"
                                    className="text-xs font-bold text-red-600 dark:text-red-400 py-1 px-1"
                                    onClick={async () => {
                                        const ok = await confirm({
                                            title: 'Quitar tarjeta',
                                            message: `¿Quitar el alias "${card}"? Los movimientos ya cargados conservarán el nombre.`,
                                            confirmLabel: 'Quitar',
                                            tone: 'danger',
                                        })
                                        if (ok && removeCard(card)) toast('Tarjeta quitada.', { tone: 'success' })
                                    }}
                                >
                                    Quitar
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            ))}
            <EntryForm kind="cards" label="Alias de tarjeta" />
        </details>
        <details className="planner-details">
            <summary>Categorías ({categories.length})</summary>
            <div className="space-y-2 mt-2">
                {categories.map(cat => {
                    const isBase = BASE_CATEGORY_IDS.has(cat.id)
                    return (
                        <div key={cat.id}>
                            {editingCatId === cat.id ? (
                                <form onSubmit={e => submitCategoryEdit(e, cat.id)} className="flex flex-wrap items-center gap-2">
                                    <input
                                        className="planner-input flex-1 min-w-28"
                                        value={catDraft.name}
                                        onChange={e => setCatDraft({ ...catDraft, name: e.target.value })}
                                        required
                                        maxLength={40}
                                        aria-label="Editar nombre de categoría"
                                        autoFocus
                                    />
                                    <input
                                        type="color"
                                        aria-label="Editar color de categoría"
                                        value={catDraft.color.startsWith('#') ? catDraft.color : '#087965'}
                                        onChange={e => setCatDraft({ ...catDraft, color: e.target.value })}
                                    />
                                    <button type="submit" className="text-indigo-600 dark:text-indigo-300 font-bold px-2 py-1">Guardar</button>
                                    <button type="button" className="text-slate-500 dark:text-slate-400 font-semibold px-2 py-1" onClick={() => setEditingCatId(null)}>Cancelar</button>
                                </form>
                            ) : (
                                <div className="flex items-center justify-between gap-2">
                                    <span className="flex items-center gap-2 min-w-0">
                                        <span className="w-3.5 h-3.5 rounded-full shrink-0" style={{ backgroundColor: cat.color }} aria-hidden="true" />
                                        <span className="truncate font-semibold">{cat.name}</span>
                                    </span>
                                    <div className="flex items-center gap-2 shrink-0">
                                        <button
                                            type="button"
                                            className="text-xs font-bold text-indigo-600 dark:text-indigo-300 underline py-1 px-1"
                                            onClick={() => {
                                                setEditingCatId(cat.id)
                                                setCatDraft({ name: cat.name, color: cat.color.startsWith('#') ? cat.color : '#087965' })
                                            }}
                                        >
                                            Editar
                                        </button>
                                        {!isBase && (
                                            <button
                                                type="button"
                                                className="text-xs font-bold text-red-600 dark:text-red-400 py-1 px-1"
                                                onClick={async () => {
                                                    const ok = await confirm({
                                                        title: 'Quitar categoría',
                                                        message: `¿Quitar la categoría "${cat.name}"? Los gastos anteriores se mostrarán como Sin categoría.`,
                                                        confirmLabel: 'Quitar',
                                                        tone: 'danger',
                                                    })
                                                    if (ok && removeCategory(cat.id)) toast('Categoría eliminada.', { tone: 'success' })
                                                }}
                                            >
                                                Quitar
                                            </button>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                    )
                })}
            </div>
            <EntryForm kind="categories" label="Nombre de categoría" />
        </details>
    </section>
}
