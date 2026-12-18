import { usePlanner } from '../context/PlannerContext'
import { formatCurrency } from '../utils/formatters'
import { balances, sumAmounts } from '../utils/planner'

function EntryForm({kind, label}) {
    const {addItem, addOption} = usePlanner()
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
        {kind === 'categories' && <input type="color" aria-label="Color de categoría" name="color" defaultValue="#6366f1" />}
        <button className="p-2 text-indigo-600 dark:text-indigo-300 font-bold">Agregar</button>
    </form>
}

export default function MonthlyTools() {
    const {data, cards, removeItem} = usePlanner()
    return <section className="space-y-3 mb-6 font-sans text-sm">
        <p className="font-bold">Ingresos del mes · {formatCurrency(balances(data).income)}</p>
        {['incomes','goals'].map(kind => {
            const goal = kind === 'goals'
            return <details key={kind} className="planner-details">
                <summary>{goal ? 'Metas de ahorro' : 'Otros ingresos'} ({data[kind].length})</summary>
                {goal && <p className="mt-2">Elegí la meta al registrar un gasto de tipo Ahorro este mes.</p>}
                {data[kind].map(item => {
                    const saved = goal ? sumAmounts(data.expenses.filter(e => e.goalId === item.id)) : 0
                    return <div key={item.id} className="my-2">
                        <div className="flex justify-between items-center gap-2">
                            <span className="break-all">{item.name} · {goal && formatCurrency(saved) + ' de '}{formatCurrency(item.amount)}</span>
                            <button className="p-2 text-red-500" onClick={() => {
                                if (window.confirm(goal ? '¿Eliminar meta? Los aportes seguirán registrados.' : '¿Eliminar ingreso?')) removeItem(kind,item.id)
                            }}>Quitar</button>
                        </div>
                        {goal && <progress className="w-full accent-emerald-500" aria-label={item.name} value={saved} max={item.amount} />}
                    </div>
                })}
                <EntryForm kind={kind} label={goal ? 'Nombre de la meta' : 'Fuente del ingreso'} />
            </details>
        })}
        <details className="planner-details">
            <summary>Tarjetas de crédito ({cards.length})</summary>
            <p className="mt-2">Usá solo un alias, sin números. Los importes corresponden al mes seleccionado.</p>
            {cards.map(card => <p key={card} className="mt-2 break-words">
                <b>{card}</b> · Registrado {formatCurrency(sumAmounts(data.expenses.filter(e => e.card === card)))} · Pendiente {formatCurrency(sumAmounts(data.maturities.filter(m => m.card === card && m.status === 'pending')))}
            </p>)}
            <EntryForm kind="cards" label="Alias de tarjeta" />
        </details>
        <details className="planner-details">
            <summary>Nueva categoría</summary>
            <EntryForm kind="categories" label="Nombre de categoría" />
        </details>
    </section>
}
