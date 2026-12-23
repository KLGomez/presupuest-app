import {ArrowUpRight} from 'lucide-react'
import {usePlannerState,usePlannerActions} from '../context/PlannerContext'
import {getMonthYearKey} from '../utils/formatters'

export default function Almanac() {
    const {selectedMonth,data} = usePlannerState()
    const {setActiveTab} = usePlannerActions()
    const [year,month] = selectedMonth.split('-').map(Number)
    const start = (new Date(year,month-1,1).getDay()+6)%7
    const length = new Date(year,month,0).getDate()
    const now = new Date()
    const today = getMonthYearKey(now)===selectedMonth ? now.getDate() : null
    return <section className="panel almanac">
        <div className="panel-head">
            <h2>Vencimientos</h2>
            <button className="subtle" onClick={()=>setActiveTab('calendar')}>Ver agenda <ArrowUpRight size={15}/></button>
        </div>
        <div className="days">
            {['Lu','Ma','Mi','Ju','Vi','Sá','Do'].map(day=><small key={day}>{day}</small>)}
            {Array.from({length},(_,i)=>{
                const date = selectedMonth+'-'+String(i+1).padStart(2,'0')
                const bills = data.maturities.filter(m=>m.date===date)
                const pending = bills.some(m=>m.status==='pending')
                return <button key={date} style={{gridColumnStart:!i?start+1:undefined}}
                    aria-current={i+1===today?'date':undefined}
                    aria-label={date+' · '+bills.length+(bills.length===1?' vencimiento':' vencimientos')}
                    onClick={()=>setActiveTab('calendar',i+1)}>
                    <span>{i+1}{!!bills.length && <i className={pending?'':'ok'}/>}</span>
                </button>
            })}
        </div>
        <div className="day-key"><span><i/>Pendiente</span><span><i className="ok"/>Pagado</span></div>
    </section>
}
