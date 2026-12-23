import {useMemo, useState} from 'react'
import {usePlannerActions, usePlannerState} from '../context/PlannerContext'
import {useFeedback} from '../context/FeedbackContext'
import {annualReport, labels, metrics} from '../utils/reports'
import {buildBiSnapshot} from '../utils/analytics'
import {formatCurrency as money} from '../utils/formatters'
import {downloadReport} from '../utils/exportReports'
import BiDashboard from './bi/BiDashboard'

const series = {income:'bg-blue-600', spending:'bg-orange-400', savings:'bg-emerald-500'}
const percent = n => n.toLocaleString('es-AR',{style:'percent',maximumFractionDigits:1})
const card = 'rounded-2xl bg-white dark:bg-slate-900 shadow-sm p-3 sm:p-6 min-w-0'
const title = 'font-hand text-xl font-bold mb-3'

function History({report,select}) {
    const [focus,setFocus] = useState('all')
    const keys = focus === 'all' ? Object.keys(series) : [focus]
    const peak = Math.max(1,...report.recorded.flatMap(m => keys.map(k => m[k])))
    return <section className={card}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className={title}>Evolución mensual</h3>
            <select aria-label="Indicador del gráfico" value={focus} onChange={e=>setFocus(e.target.value)} className="planner-input">
                <option value="all">Comparar los tres</option>
                {Object.keys(series).map(k=><option key={k} value={k}>{metrics[k]}</option>)}
            </select>
        </div>
        <div className="flex flex-wrap gap-4 text-xs my-3">
            {keys.map(k=><span key={k}><i className={'inline-block rounded-full w-2 h-2 mr-1 '+series[k]} />{metrics[k]}</span>)}
        </div>
        <p className="text-xs opacity-75">{money(peak)}</p>
        <div className="grid grid-cols-12 gap-px sm:gap-2 border-t border-slate-400/30">
            {report.months.map((m,i)=>{
                const summary = m.key + ' · ' + (m.state || keys.map(k=>metrics[k]+' '+money(m[k])).join(' · '))
                return <button key={m.key} title={summary} aria-label={summary} aria-pressed={m.key===report.current.key}
                    onClick={()=>select(m.key)} className="hover:bg-indigo-500/10 aria-pressed:bg-indigo-500/15 rounded-b-lg">
                    <span className="flex h-40 justify-center items-end gap-px border-b border-slate-400/50">
                        {m.state ? <span className="text-slate-400">–</span> : keys.map(k=>
                            <span key={k} className={'w-1/4 max-w-5 rounded-t-sm '+series[k]}
                                style={{height:m[k] ? Math.max(1,100*m[k]/peak)+'%' : 0}} />)}
                    </span>
                    <span className="block py-2 text-[10px] sm:text-sm">{labels[i]}</span>
                </button>
            })}
        </div>
        <p className="mt-2 text-xs opacity-75">Elegí una barra para consultar el mes. Un guion indica que faltan datos.</p>
    </section>
}

export default function Reports({ userId = null }) {
    const {categories, data, db} = usePlannerState()
    const {setSelectedMonth} = usePlannerActions()
    const {toast} = useFeedback()
    const report = useMemo(()=>annualReport(db,data.monthKey,categories),[data,categories,db])
    const biSnapshot = useMemo(()=>buildBiSnapshot(db,data.monthKey,categories),[db,data,categories])
    const [view,setView] = useState('bi')
    const [compare,setCompare] = useState(report.previous.key)
    const [busy,setBusy] = useState('')
    const {months,year,current,previous,recorded,total,distribution} = report
    const options = previous.key.startsWith(year) ? months : [previous,...months]
    const other = options.find(m=>m.key===compare) || previous
    const errors = months.filter(m=>m.state==='Error de lectura')
    async function download(type) {
        setBusy(type)
        try { await downloadReport(report,type) }
        catch {toast('No se pudo crear el archivo. Volvé a intentarlo.', { tone: 'error' })}
        finally {setBusy('')}
    }
    return <div className="space-y-5 font-sans text-sm tabular-nums">
        <div className="flex flex-wrap justify-between items-start gap-3">
            <div><h2 className="text-3xl font-hand font-bold">{view === 'bi' ? `Inteligencia BI · ${data.monthKey}` : `Informe anual · ${year}`}</h2>
                <p>{view === 'bi' ? 'Análisis local e instantáneo · Importes en ARS' : `${recorded.length} de 12 meses con registros · Importes en ARS`}</p></div>
            <div className="flex flex-wrap gap-2 items-center">
                {['xlsx','pdf'].map(type=><button key={type} disabled={!!busy || !recorded.length}
                    onClick={()=>download(type)} className="rounded-xl bg-indigo-600 text-white font-semibold px-4 py-3 disabled:opacity-50">
                    {busy===type ? 'Preparando…' : type==='xlsx' ? 'Exportar Excel' : 'Exportar PDF'}
                </button>)}
            </div>
        </div>
        <div className="bi-tabs" role="tablist" aria-label="Vista de informes">
            <button
                type="button"
                role="tab"
                id="tab-bi"
                aria-selected={view === 'bi'}
                aria-controls="panel-bi"
                className="bi-tab"
                onClick={() => setView('bi')}
            >
                Inteligencia BI
            </button>
            <button
                type="button"
                role="tab"
                id="tab-annual"
                aria-selected={view === 'annual'}
                aria-controls="panel-annual"
                className="bi-tab"
                onClick={() => setView('annual')}
            >
                Resumen anual
            </button>
        </div>
        {view === 'bi' ? (
            <div role="tabpanel" id="panel-bi" aria-labelledby="tab-bi">
                <BiDashboard snapshot={biSnapshot} categories={categories} userId={userId} onSelectMonth={setSelectedMonth} />
            </div>
        ) : (
        <div role="tabpanel" id="panel-annual" aria-labelledby="tab-annual" className="space-y-5">
        {!!errors.length && <p role="alert">Informe parcial. No se pudieron leer {errors.map(m=>m.key).join(', ')}.</p>}
        {!recorded.length && <p className={card}>Todavía no hay registros disponibles para este año. Cambiá de mes o cargá tu primer movimiento.</p>}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {['income','spending','savings','available'].map(k=><div key={k} className={card}>
                <p>{metrics[k]}</p>
                <strong className="text-base sm:text-2xl break-words">{money(total[k])}</strong>
                {k==='savings' && total.income>0 && <p>{percent(total.savings/total.income)} de ingresos</p>}
            </div>)}
        </div>
        <History report={report} select={setSelectedMonth}/>
        <div className="grid lg:grid-cols-2 gap-5">
            <section className={card}>
                <h3 className={title}>Comparar {current.key} con <select aria-label="Mes de comparación" className="planner-input text-sm font-sans" value={compare} onChange={e=>setCompare(e.target.value)}>
                    {options.filter(m=>m!==current).map(m=><option key={m.key}>{m.key}</option>)}
                </select></h3>
                <div className="overflow-x-auto">
                    <table className="w-full text-right text-xs sm:text-sm whitespace-nowrap">
                        <thead><tr><th/><th>{current.key}</th><th>{other.key}</th><th>Cambio</th></tr></thead>
                        <tbody>{Object.entries(metrics).map(([k,label])=>{
                            const delta = Math.round((current[k]-other[k])*100)/100
                            return <tr key={k} className="border-b border-slate-400/20">
                                <th className="text-left py-3 pr-2">{label}</th>
                                {[current,other].map(m=><td className="px-1" key={m.key}>{m.state || money(m[k])}</td>)}
                                <td>{Number.isFinite(delta) ? (delta>0?'+':'')+money(delta) : '–'}</td>
                            </tr>
                        })}</tbody>
                    </table>
                </div>
                {current.data && <div className="mt-5 bg-indigo-500/10 rounded-xl p-4 space-y-1">
                    <h4 className="font-bold">{current.key===report.currentKey ? 'Saldo estimado al cierre' : 'Saldo tras pendientes'} · {money(current.closing)}</h4>
                    <p>Disponible menos {money(current.pending)} en vencimientos pendientes.</p>
                    {current.key===report.currentKey && <p>Se descuentan además {money(current.extra)} por días restantes, según el promedio diario hasta hoy. Excluye cuotas, repeticiones, pagos de calendario y ahorros del promedio.</p>}
                </div>}
            </section>
            <section className={card}>
                <h3 className={title}>Distribución del presupuesto anual</h3>
                <p className="mb-4">Planificado {money(total.budget)} · Uso incluye ahorro</p>
                {!distribution.length && <p>Sin categorías con movimientos o presupuesto.</p>}
                {distribution.map((c,i)=><div key={i} className="mb-4">
                    <div className="flex justify-between gap-2"><b className="break-words min-w-0">{c.name}</b><span>{percent(c.share)}</span></div>
                    <div className="h-2 my-1 bg-slate-400/20 rounded-full"><div className="bg-indigo-500 h-full rounded-full" style={{width:100*c.share+'%'}}/></div>
                    <p className="text-xs">Plan {money(c.budget)} · Uso {money(c.amount)}</p>
                </div>)}
            </section>
        </div>
        </div>
        )}
    </div>
}
