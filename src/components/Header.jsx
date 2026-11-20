import { ChevronLeft, ChevronRight, Volume2, VolumeX, Sun, Moon, Plus } from 'lucide-react';
import { usePlanner } from '../context/PlannerContext';
import { useSound } from '../context/SoundContext';
import { useTheme } from '../context/ThemeContext';

const Header = ({ onOpenNewExpense }) => {
    const { selectedMonth, setSelectedMonth, activeTab, setActiveTab } = usePlanner();
    const { playClick, toggleMute, isMuted } = useSound();
    const { isDark, toggleTheme } = useTheme();

    const handlePrevMonth = () => {
        playClick();
        const [year, month] = selectedMonth.split('-').map(Number);
        const date = new Date(year, month - 2, 1);
        setSelectedMonth(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`);
    };

    const handleNextMonth = () => {
        playClick();
        const [year, month] = selectedMonth.split('-').map(Number);
        const date = new Date(year, month, 1);
        setSelectedMonth(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`);
    };

    const [year, month] = selectedMonth.split('-');
    const dateObj = new Date(year, month - 1);
    const monthName = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' }).format(dateObj);

    return (
        <header className="w-full space-y-4">
            {/* Contenedor Principal: Flexbox limpio con justify-between */}
            <div className="flex justify-between items-center w-full gap-4">
                {/* Grupo Izquierdo: Título y pestañas de navegación (Desktop) */}
                <div className="flex items-center gap-4 lg:gap-6 min-w-0">
                    <h1 className="text-2xl sm:text-3xl font-bold flex items-center gap-2 font-hand text-slate-800 dark:text-slate-100 tracking-tight shrink-0">
                        📋 Planner
                    </h1>

                    {/* Pestañas de escritorio */}
                    <nav className="hidden md:flex items-center gap-1 bg-white/70 dark:bg-slate-900/70 backdrop-blur-sm rounded-xl p-1 shadow-xs border border-slate-200/50 dark:border-slate-800" aria-label="Navegación principal">
                        {[
                            { id: 'dashboard', label: '📊 Tablero' },
                            { id: 'planning', label: '📝 Plan' },
                            { id: 'calendar', label: '📅 Calendario' },
                        ].map(tab => (
                            <button
                                key={tab.id}
                                onClick={() => { playClick(); setActiveTab(tab.id); }}
                                className={`px-3.5 py-1.5 rounded-lg text-sm font-hand font-bold transition-all cursor-pointer ${
                                    activeTab === tab.id
                                        ? 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 shadow-xs'
                                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-white/50 dark:hover:bg-slate-800/50'
                                }`}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </nav>
                </div>

                {/* Grupo Derecho: Controles (+ Nuevo Gasto, Toggle Tema, Botón Sonido) */}
                <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                    {/* Botón + Nuevo Gasto (Desktop) */}
                    <button
                        onClick={() => { playClick(); onOpenNewExpense?.(); }}
                        className="hidden md:flex items-center gap-2 px-4 py-2 bg-indigo-600 dark:bg-indigo-500 text-white rounded-xl font-medium text-sm shadow-sm hover:bg-indigo-700 dark:hover:bg-indigo-600 hover:shadow-md transition-all active:scale-95 cursor-pointer"
                    >
                        <Plus size={18} />
                        <span>Nuevo Gasto</span>
                    </button>

                    {/* Toggle Modo Oscuro / Claro */}
                    <button
                        onClick={toggleTheme}
                        className="touch-target rounded-xl text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-white/80 dark:hover:bg-slate-800/80 transition-colors shadow-xs cursor-pointer"
                        title={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
                        aria-label={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
                    >
                        {isDark ? <Sun size={20} className="text-amber-400" /> : <Moon size={20} className="text-indigo-600" />}
                    </button>

                    {/* Toggle Sonido */}
                    <button
                        onClick={toggleMute}
                        className="touch-target rounded-xl text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-white/80 dark:hover:bg-slate-800/80 transition-colors shadow-xs cursor-pointer"
                        title={isMuted ? 'Activar sonido' : 'Silenciar'}
                        aria-label={isMuted ? 'Activar sonido' : 'Silenciar'}
                    >
                        {isMuted ? <VolumeX size={20} /> : <Volume2 size={20} />}
                    </button>
                </div>
            </div>

            {/* Selector de Mes: Con respiro y alineación adecuada */}
            <div className="flex items-center justify-between sm:justify-end w-full">
                <div className="flex items-center justify-between w-full sm:w-auto bg-white/90 dark:bg-slate-900/90 backdrop-blur-md p-1.5 rounded-2xl shadow-xs border border-slate-200/60 dark:border-slate-800 transition-colors">
                    <button
                        onClick={handlePrevMonth}
                        className="touch-target rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors text-slate-600 dark:text-slate-300 cursor-pointer"
                        aria-label="Mes anterior"
                    >
                        <ChevronLeft size={22} />
                    </button>
                    <span className="font-sans font-bold capitalize flex-1 sm:flex-initial sm:min-w-[160px] text-center text-base sm:text-lg text-slate-800 dark:text-slate-100 select-none px-3">
                        {monthName}
                    </span>
                    <button
                        onClick={handleNextMonth}
                        className="touch-target rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors text-slate-600 dark:text-slate-300 cursor-pointer"
                        aria-label="Mes siguiente"
                    >
                        <ChevronRight size={22} />
                    </button>
                </div>
            </div>
        </header>
    );
};

export default Header;
