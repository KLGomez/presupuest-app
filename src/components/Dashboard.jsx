import {createElement, lazy, Suspense, useState} from 'react'
import {ArrowUpRight,ArrowDownLeft,Building2,PiggyBank,Eye,EyeOff,ChevronRight,Utensils,Bus,Lightbulb,Popcorn,HeartPulse,House,GraduationCap,CreditCard,Shapes,ReceiptText,Plus} from 'lucide-react'
import {balances,totals,sumAmounts} from '../utils/planner'
import {usePlannerState,usePlannerActions,usePlannerUi} from '../context/PlannerContext'
import {formatCurrency as money, formatDate} from '../utils/formatters'
import {EXPENSE_TYPES, paymentMethodLabel} from '../utils/constants'
import Almanac from './Almanac'

const BudgetPlanner = lazy(() => import('./BudgetPlanner'))
const Calendar = lazy(() => import('./Calendar'))

const icons = {food:Utensils,transport:Bus,utilities:Lightbulb,entertainment:Popcorn,health:HeartPulse,home:House,housing:Building2,education:GraduationCap,debt:CreditCard,savings:PiggyBank}
const colors = ['#37c6a3','#9991f5','#f8bf63','#f38b88']

function Balance() {
    const {data} = usePlannerState()
    const {setActiveTab} = usePlannerActions()
    const [hidden,hide] = useState(false)
    const {income,available,pending,projected,fromSavings} = balances(data)
    const savings = sumAmounts(data.expenses.filter(e=>e.type==='savings'))
    const spent = sumAmounts(data.expenses.filter(e=>e.type!=='savings'))
    const show = n=>hidden?'••••':money(n)
    return <section className="balance">
        <div>
            <div className="balance-label">Saldo disponible
                <button aria-label={hidden?'Mostrar saldo':'Ocultar saldo'} onClick={()=>hide(!hidden)}>{hidden?<EyeOff size={18}/>:<Eye size={18}/>}</button>
            </div>
            <strong>{show(available)}</strong>
            {fromSavings > 0 && <p className="text-xs opacity-90 mt-1">De ahorros: {show(fromSavings)} (no resta del disponible)</p>}
            {pending ? <button className="forecast" onClick={()=>setActiveTab('calendar')}>Tras pagar {show(pending)} quedan {show(projected)} <ChevronRight size={15}/></button>
                : <button className="forecast" onClick={()=>setActiveTab(income?'reports':'planning')}>{income?'Ver informe anual':'Cargar ingresos'} <ChevronRight size={15}/></button>}
        </div>
        <div className="balance-stats">
            {[[ArrowDownLeft,'Ingresos',income],[ArrowUpRight,'Gastos',spent],[PiggyBank,'Ahorro',savings]].map(([Icon,label,value])=>
                <div key={label}><div>{createElement(Icon,{size:17})}{label}</div><b>{show(value)}</b></div>)}
        </div>
    </section>
}

function BudgetRows() {
    const {data,categories} = usePlannerState()
    const {setActiveTab} = usePlannerActions()
    const [expanded,setExpanded] = useState(false)
    const {totalBudgeted,difference} = totals(data)
    const rows = categories.map(c=>({...c,plan:data.budgets[c.id] || 0,
        used:sumAmounts(data.expenses.filter(e=>e.categoryId===c.id))}))
        .sort((a,b)=>b.used-a.used || b.plan-a.plan)
    return <section className="panel">
        <div className="panel-head"><h2>Presupuesto por categoría</h2>
            <button className="subtle" onClick={()=>setActiveTab('planning')}>Editar <ArrowUpRight size={15}/></button>
        </div>
        <p className="hint">{totalBudgeted ? money(totalBudgeted)+' asignados · '+money(difference)+' restantes' : 'Asigná un límite mensual a cada categoría.'}</p>
        {rows.slice(0,expanded?rows.length:4).map(c=>{
            const Icon = Object.hasOwn(icons,c.id) ? icons[c.id] : Shapes
            const percent = c.plan ? 100*c.used/c.plan : 0
            return <div className="category-row" key={c.id} style={{'--tone':c.color}}>
                <span className="category-icon"><Icon size={19}/></span>
                <div className="grow min-w-0">
                    <div className="category-info"><b>{c.name}</b>
                        <span className={percent>100?'over':''}>{money(c.used)} <small>{c.plan?' / '+money(c.plan):' · Sin límite'}</small></span>
                    </div>
                    <div className="track"><span style={{width:Math.min(100,percent)+'%', background:percent>100?'#ec6570':c.color}}/></div>
                    {percent>=80 && <small className={percent>100?'over':''}>{percent>100?'Excedido':percent===100?'Al límite':'Cerca del límite'}</small>}
                </div>
            </div>
        })}
        {rows.length>4 && <button className="subtle expand" onClick={()=>setExpanded(!expanded)}>{expanded?'Mostrar menos':'Ver las '+rows.length+' categorías'}</button>}
    </section>
}

function Distribution(){
    const {data} = usePlannerState()
    const {filterType,setFilterType} = usePlannerUi()
    const all = sumAmounts(data.expenses)
    const stats = EXPENSE_TYPES.map((type,i)=>{
        const amount = sumAmounts(data.expenses.filter(e=>e.type===type.id))
        return {...type,amount,color:colors[i],percent:all?amount*100/all:0}
    })
    const stops = stats.map((s,i)=>s.color+' 0 '+stats.slice(0,i+1).reduce((v,r)=>v+r.percent,0)+'%')
    return <section className="panel distribution">
        <div className="panel-head"><h2>Distribución por tipo</h2></div>
        <div className="type-ring" style={{background:all?'conic-gradient('+stops.join(',')+')':'var(--line)'}}>
            <div><small>Total del mes</small><b>{money(all)}</b></div>
        </div>
        <div className="legend">{stats.map(s=><button key={s.id} aria-pressed={filterType===s.id} title="Filtrar movimientos"
            onClick={()=>setFilterType(filterType===s.id?'all':s.id)}>
            <i style={{background:s.color}}/>{s.label}<span>{Math.round(s.percent)}%</span></button>)}</div>
    </section>
}

function Movements({open}){
    const {data,categories} = usePlannerState()
    const {filterType,setFilterType} = usePlannerUi()
    const list = data.expenses.filter(e=>filterType==='all'||e.type===filterType)
    return <section className="panel movements">
        <div className="panel-head"><h2>Últimos movimientos</h2><select className="planner-input" aria-label="Filtrar movimientos" value={filterType} onChange={e=>setFilterType(e.target.value)}>
            <option value="all">Todos</option>{EXPENSE_TYPES.map(type=><option key={type.id} value={type.id}>{type.label}</option>)}
        </select></div>
        {!list.length && <p className="hint">{data.expenses.length?'No hay movimientos con este filtro.':'Tus gastos y aportes de ahorro aparecerán acá.'}</p>}
        {list.slice(0,5).map(e=>{
            const methodLabel = paymentMethodLabel(e)
            return <div className="movement" key={e.id}><ReceiptText size={18}/><div><b>{e.description}</b>
                <small>{formatDate(e.date)} · {categories.find(c=>c.id===e.categoryId)?.name}{methodLabel ? ` · ${methodLabel}` : ''}{e.addedBy ? ` · ${e.addedBy}` : ''}</small></div><b>{money(e.amount)}</b></div>
        })}
        <button className="subtle expand" onClick={open}>{list.length?'Ver y editar movimientos':<><Plus size={16}/>Registrar gasto</>}</button>
    </section>
}

export default function Dashboard({activeSection,onOpenNewExpense}){
    if(activeSection==='calendar') return <div className="max-w-5xl mx-auto"><Suspense fallback={<p className="panel">Cargando calendario…</p>}><Calendar/></Suspense></div>
    if(activeSection==='planning') return <div className="overview"><Suspense fallback={<p className="panel">Cargando planificación…</p>}><BudgetPlanner/></Suspense><div className="grid gap-5"><Almanac/><Balance/></div></div>
    return <div className="overview">
        <Balance/><Almanac/><BudgetRows/><Distribution/><Movements open={onOpenNewExpense}/>
    </div>
}
