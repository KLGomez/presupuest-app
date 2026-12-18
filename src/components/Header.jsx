import {createElement} from 'react'
import {ChevronLeft,ChevronRight,Volume2,VolumeX,Sun,Moon,Plus,ChartColumn,LayoutGrid,CalendarDays,SlidersHorizontal,Wallet,CalendarRange} from 'lucide-react'
import {usePlanner} from '../context/PlannerContext'
import {useSound} from '../context/SoundContext'
import {useTheme} from '../context/ThemeContext'
import {shiftMonth} from '../utils/planner'
import Reminders from './Reminders'

const sections = [
    ['dashboard','Resumen',LayoutGrid,'Resumen mensual'],
    ['planning','Planificación',SlidersHorizontal,'Planificación'],
    ['calendar','Calendario',CalendarDays,'Calendario'],
    ['reports','Informes',ChartColumn,'Informes']
]

export default function Header({onOpenNewExpense,account}) {
    const {selectedMonth,setSelectedMonth,activeTab,setActiveTab} = usePlanner()
    const {playClick,toggleMute,isMuted} = useSound()
    const {isDark,toggleTheme} = useTheme()
    const month = new Date(selectedMonth+'-01T00:00:00').toLocaleDateString('es-AR',{month:'long',year:'numeric'}).replace(' de ',' ')
    return <>
        <header className="mast">
            <div className="wrap mast-inner">
                <button className="brand" onClick={()=>setActiveTab('dashboard')}><span><Wallet size={22}/></span>PresupuestApp</button>
                <nav aria-label="Navegación principal">
                    {sections.map(([id,label,Icon])=><button key={id} aria-current={activeTab===id?'page':undefined}
                        onClick={()=>{playClick();setActiveTab(id)}}>{createElement(Icon,{size:17})}{label}</button>)}
                </nav>
                <div className="tools">
                    <button aria-label={isMuted?'Activar sonido':'Silenciar'} onClick={toggleMute}>{isMuted?<VolumeX/>:<Volume2/>}</button>
                    <button aria-label={isDark?'Cambiar a modo claro':'Cambiar a modo oscuro'} onClick={toggleTheme}>{isDark?<Sun/>:<Moon/>}</button>
                    <Reminders/>
                    {account}
                </div>
            </div>
        </header>
        <div className="wrap page-heading">
            <h1>{sections.find(s=>s[0]===activeTab)[3]}</h1>
            <div className="month-picker">
                <button aria-label="Mes anterior" onClick={()=>setSelectedMonth(shiftMonth(selectedMonth,-1))}><ChevronLeft size={17}/></button>
                <label><CalendarRange size={16}/>{month}
                    <input type="month" aria-label="Elegir mes" value={selectedMonth} min="1900-01" max="9999-12"
                        onClick={e=>{if (e.currentTarget.type==='month') e.currentTarget.showPicker?.()}} onChange={e=>{if(e.target.validity.valid && e.target.value)setSelectedMonth(e.target.value)}}/>
                </label>
                <button aria-label="Mes siguiente" onClick={()=>setSelectedMonth(shiftMonth(selectedMonth,1))}><ChevronRight size={17}/></button>
            </div>
            <button className="add-expense" onClick={onOpenNewExpense}><Plus size={19}/>Nuevo gasto</button>
        </div>
    </>
}
