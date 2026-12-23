import { useEffect, useRef, useState } from 'react';
import { usePlannerActions, usePlannerState, usePlannerUi } from '../context/PlannerContext';
import { useFeedback } from '../context/FeedbackContext';
import { EXPENSE_TYPES } from '../utils/constants';
import { formatCurrency } from '../utils/formatters';
import { lastDate } from '../utils/planner';
import { m, AnimatePresence } from 'framer-motion';
import { Check, AlertCircle, ArrowRight, Pencil, Trash2, X } from 'lucide-react';

const TYPE_COLORS = {
    need: '#6366f1', // indigo
    want: '#ec4899', // pink
    savings: '#10b981', // emerald
    debt: '#f59e0b', // amber
};

const Calendar = () => {
    const { selectedMonth, data } = usePlannerState();
    const {
        addMaturity,
        editMaturity,
        reopenMaturity,
        deleteMaturity,
        deleteSeriesPending,
    } = usePlannerActions();
    const { calendarDay, setCalendarDay, setExpenseToPrefill } = usePlannerUi();
    const { confirm, toast } = useFeedback();
    const lastTriggerRef = useRef(null);

    const selectedDay = calendarDay;
    const setSelectedDay = setCalendarDay;
    const [editingMaturityId, setEditingMaturityId] = useState(null);

    const closeDayModal = () => {
        setEditingMaturityId(null);
        setSelectedDay(null);
    };

    useEffect(() => {
        if (!selectedDay) return undefined;
        lastTriggerRef.current = document.activeElement;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        const onKeyDown = (e) => {
            if (e.key === 'Escape') {
                setEditingMaturityId(null);
                setSelectedDay(null);
            }
        };
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.body.style.overflow = previousOverflow;
            document.removeEventListener('keydown', onKeyDown);
            const prev = lastTriggerRef.current;
            lastTriggerRef.current = null;
            if (prev && typeof prev.focus === 'function' && prev.isConnected) {
                prev.focus();
            }
        };
    }, [selectedDay, setSelectedDay]);

    // ── Calendar grid calculation ──────────────────────────────────────────
    const [year, month] = selectedMonth.split('-').map(Number);
    const daysInMonth = new Date(year, month, 0).getDate();
    const firstDay = new Date(year, month - 1, 1).getDay(); // 0 = Sun
    // Monday-first offset
    const startOffset = firstDay === 0 ? 6 : firstDay - 1;

    const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);
    const blanks = Array.from({ length: startOffset }, (_, i) => i);

    // ── Form state ────────────────────────────────────────────────────────
    const [formData, setFormData] = useState({
        service: '',
        amount: '',
        type: EXPENSE_TYPES[0].id,
        date: '',
    });
    const [repeatMode, setRepeatMode] = useState('once');
    const [repeatCount, setRepeatCount] = useState('12');

    const resetForm = (day = selectedDay) => {
        setEditingMaturityId(null);
        setRepeatMode('once');
        setRepeatCount('12');
        setFormData({
            service: '',
            amount: '',
            type: EXPENSE_TYPES[0].id,
            date: day ? selectedMonth + '-' + String(day).padStart(2, '0') : selectedMonth + '-01',
        });
    };

    // ── Helpers ────────────────────────────────────────────────────────────
    const getDayMaturities = (day) => {
        const dateStr = `${selectedMonth}-${String(day).padStart(2, '0')}`;
        return (data.maturities || []).filter(m => m.date === dateStr);
    };

    const isToday = (day) => {
        const today = new Date();
        return (
            today.getDate() === day &&
            today.getMonth() + 1 === month &&
            today.getFullYear() === year
        );
    };

    const isPast = (day) => {
        const date = new Date(year, month - 1, day);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        return date < today;
    };

    const getTypeColor = (type) =>
        TYPE_COLORS[type] ||
        EXPENSE_TYPES.find(t => t.id === type)?.color ||
        '#94a3b8';

    // ── Handlers ───────────────────────────────────────────────────────────
    const handleDayClick = (day) => {
        setSelectedDay(day);
        resetForm(day);
    };

    const handleStartEdit = (maturity) => {
        setEditingMaturityId(maturity.id);
        setFormData({
            service: maturity.service,
            amount: String(maturity.amount),
            type: maturity.type || EXPENSE_TYPES[0].id,
            date: maturity.date,
        });
    };

    const handleSaveMaturity = (e) => {
        e.preventDefault();
        const service = formData.service.trim();
        const amount = Number(formData.amount);
        const date = formData.date || (selectedMonth + '-' + String(selectedDay).padStart(2, '0'));
        if (!service || !Number.isFinite(amount) || amount <= 0) return;

        if (editingMaturityId) {
            if (editMaturity(editingMaturityId, { service, amount, type: formData.type, date })) {
                toast('Vencimiento actualizado.', { tone: 'success' });
                const newDay = Number(date.slice(-2));
                if (newDay !== selectedDay) setSelectedDay(newDay);
                resetForm(newDay);
            }
            return;
        }

        const count = !editingMaturityId && repeatMode === 'monthly' ? Number(repeatCount) : 1;
        if (repeatMode === 'monthly' && (!Number.isInteger(count) || count < 2 || count > 60)) return;

        if (addMaturity({
            service,
            amount,
            type: formData.type,
            date,
        }, count)) {
            if (count > 1) {
                toast(`Se programaron ${count} vencimientos mensuales.`, { tone: 'success' });
            }
            resetForm(selectedDay);
        }
    };

    const handleConvertToExpense = (maturity) => {
        setEditingMaturityId(null);
        setExpenseToPrefill(maturity);
        setSelectedDay(null);
    };

    const handleDelete = async (id) => {
        const ok = await confirm({
            title: 'Eliminar vencimiento',
            message: '¿Eliminar este vencimiento?',
            confirmLabel: 'Eliminar',
            tone: 'danger',
        });
        if (ok) {
            if (editingMaturityId === id) resetForm(selectedDay);
            deleteMaturity(id);
        }
    };

    const handleDeleteSeries = async (seriesId) => {
        const ok = await confirm({
            title: 'Eliminar serie pendiente',
            message: 'Se eliminarán este vencimiento y los pagos pendientes futuros de esta serie. Los gastos ya pagados se conservarán. ¿Continuar?',
            confirmLabel: 'Eliminar serie',
            tone: 'danger',
        });
        if (!ok) return;
        const removed = deleteSeriesPending(seriesId);
        if (removed > 0) {
            setEditingMaturityId(null);
            toast(
                removed === 1
                    ? 'Se eliminó 1 vencimiento pendiente de la serie.'
                    : `Se eliminaron ${removed} vencimientos pendientes de la serie.`,
                { tone: 'success' }
            );
        }
    };

    // ── Type label helper ──────────────────────────────────────────────────
    const getTypeLabel = (typeId) =>
        EXPENSE_TYPES.find(t => t.id === typeId)?.label || typeId;

    // ── Render ─────────────────────────────────────────────────────────────
    return (
        <div className="w-full relative">
            <section className="panel overflow-visible">
                <h2 className="text-xl sm:text-2xl font-bold font-hand text-slate-700 dark:text-slate-100 mb-4 sm:mb-6 flex items-center justify-between">
                    <span>Vencimientos del mes</span>
                    <div className="text-xs font-sans text-slate-400 dark:text-slate-500 font-normal">
                        Elegí un día
                    </div>
                </h2>

                {/* ── Day-of-week headers ── */}
                <div className="grid grid-cols-7 gap-1 sm:gap-3 mb-3 font-sans">
                    {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map(d => (
                        <div key={d} className="text-center font-bold text-slate-500 dark:text-slate-400 py-1 sm:py-2 text-xs sm:text-sm border-b-2 border-neutral-200 dark:border-slate-800">
                            {d}
                        </div>
                    ))}
                </div>

                {/* ── Calendar grid ── */}
                <div className="w-full overflow-x-auto pb-1">
                    <div className="grid grid-cols-7 gap-1 sm:gap-3 bg-neutral-50/80 dark:bg-slate-900/60 p-1 sm:p-4 rounded-2xl border border-neutral-200/80 dark:border-slate-800 transition-colors">
                        {blanks.map(b => (
                            <div key={`blank-${b}`} className="min-w-0" />
                        ))}

                        {days.map(day => {
                            const maturities = getDayMaturities(day);
                            const isDayPast = isPast(day);
                            const hasPending = maturities.some(m => m.status === 'pending');
                            const isAlert = isDayPast && hasPending;
                            const isCurrentDay = isToday(day);

                            return (
                                <button
                                    type="button"
                                    aria-label={day + ' · ' + maturities.length + (maturities.length === 1 ? ' vencimiento' : ' vencimientos')}
                                    aria-current={isCurrentDay ? 'date' : undefined}
                                    key={day}
                                    onClick={() => handleDayClick(day)}
                                    className={`
                                    min-w-0 min-h-[56px] h-14 sm:h-20 md:h-24 relative rounded-xl border p-1.5 sm:p-2.5
                                    flex flex-col justify-between
                                    cursor-pointer transition hover:shadow-md active:scale-95
                                    text-xs sm:text-sm select-none
                                    ${isCurrentDay
                                            ? 'bg-slate-50 dark:bg-indigo-950/40 border-slate-300 dark:border-indigo-600/70 shadow-sm'
                                            : 'bg-white dark:bg-slate-800/90 border-neutral-200 dark:border-slate-700/80 hover:bg-neutral-50 dark:hover:bg-slate-700/60'
                                        }
                                `}
                                >
                                    <span className={`
                                    font-sans font-bold text-base sm:text-lg leading-none block tabular-nums
                                    ${isCurrentDay ? 'text-blue-600 dark:text-indigo-400 font-extrabold' : 'text-slate-600 dark:text-slate-300 group-hover:text-slate-800 dark:group-hover:text-slate-100'}
                                `}>
                                        {day}
                                    </span>

                                    {/* Alert icon — pulsing if overdue + pending */}
                                    {isAlert && (
                                        <m.div
                                            animate={{ scale: [1, 1.25, 1], opacity: [1, 0.6, 1] }}
                                            transition={{ repeat: Infinity, duration: 1.4 }}
                                            className="absolute top-1.5 right-1.5 text-red-500"
                                        >
                                            <AlertCircle size={14} />
                                        </m.div>
                                    )}

                                    {/* Maturity dots — color by type */}
                                    <div className="flex flex-wrap gap-[3px] mt-1">
                                        {maturities.map(m => (
                                            <div
                                                key={m.id}
                                                title={`${m.service} — ${formatCurrency(m.amount)} (${m.status === 'paid' ? 'Pagado' : 'Pendiente'})`}
                                                className={`w-2.5 h-2.5 sm:w-2 sm:h-2 rounded-full border border-black/10 transition-opacity ${m.status === 'paid' ? 'opacity-35' : ''}`}
                                                style={{ backgroundColor: m.status === 'paid' ? '#94a3b8' : getTypeColor(m.type) }}
                                            />
                                        ))}
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                </div>{/* end overflow-x-auto */}
            </section>

            {/* ── Day popup ─────────────────────────────────────────────── */}
            <AnimatePresence>
                {selectedDay && (
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-label="Vencimientos del día"
                        onMouseDown={e => { if (e.target === e.currentTarget) closeDayModal(); }}
                        className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-4 transition-opacity"
                    >
                        <m.div
                            initial={{ scale: 0.92, opacity: 0, y: 16 }}
                            animate={{ scale: 1, opacity: 1, y: 0 }}
                            exit={{ scale: 0.92, opacity: 0, y: 16 }}
                            className="max-w-md w-full"
                        >
                            <div className="panel shadow-2xl">

                                {/* Header */}
                                <div className="flex justify-between items-center mb-4 border-b border-slate-200 dark:border-slate-700 pb-2">
                                    <h3 className="font-hand font-bold text-lg sm:text-xl text-slate-700 dark:text-amber-100">
                                        {new Date(year, month-1, selectedDay).toLocaleDateString('es-AR',{day:'numeric',month:'long'})}
                                    </h3>
                                    <button
                                        onClick={closeDayModal}
                                        className="touch-target rounded-full text-slate-400 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-100 transition-colors"
                                        aria-label="Cerrar modal de día"
                                    >
                                        <X size={20} />
                                    </button>
                                </div>

                                {/* Maturity list */}
                                <div className="space-y-2.5 mb-4 max-h-[42vh] overflow-y-auto pr-1">
                                    {getDayMaturities(selectedDay).map(m => {
                                        const color = getTypeColor(m.type);
                                        const isPaid = m.status === 'paid';
                                        return (
                                            <div
                                                key={m.id}
                                                className={`p-3 rounded-xl bg-white/90 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 transition-opacity ${isPaid ? 'opacity-60' : ''}`}
                                            >
                                                {/* Row 1: dot + name + amount */}
                                                <div className="flex items-center gap-2 mb-2 font-sans">
                                                    <div
                                                        className="w-3 h-3 rounded-full flex-shrink-0"
                                                        style={{ backgroundColor: isPaid ? '#94a3b8' : color }}
                                                    />
                                                    <span className={`font-bold text-base flex-1 ${isPaid ? 'line-through text-slate-400 dark:text-slate-500' : 'text-slate-700 dark:text-slate-100'}`}>
                                                        {[m.service, m.card, m.sequence].filter(Boolean).join(' · ')}
                                                    </span>
                                                    <span className="text-sm text-slate-800 dark:text-slate-100 font-bold tabular-nums">
                                                        {formatCurrency(m.amount)}
                                                    </span>
                                                </div>

                                                {/* Row 2: type badge + action buttons */}
                                                <div className="flex items-center justify-between gap-1.5 flex-wrap pt-1.5 border-t border-slate-100 dark:border-slate-700/60 font-sans">
                                                    <span
                                                        className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full text-white"
                                                        style={{ backgroundColor: color }}
                                                    >
                                                        {getTypeLabel(m.type)}
                                                    </span>

                                                    <div className="flex items-center gap-1.5 ml-auto flex-wrap justify-end">
                                                        {/* Toggle paid/pending */}
                                                        <button
                                                            disabled={!isPaid || !!m.expenseId}
                                                            onClick={() => reopenMaturity(m.id)}
                                                            className={`touch-target min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wide border transition-all ${isPaid
                                                                ? 'bg-green-100 dark:bg-green-950/50 text-green-700 dark:text-green-300 border-green-200 dark:border-green-800 hover:bg-green-200'
                                                                : 'bg-white dark:bg-slate-700 border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-600'
                                                                }`}
                                                        >
                                                            {isPaid ? (
                                                                <span className="flex items-center gap-1"><Check size={14} /> {m.expenseId ? 'Pagado' : 'Pagado · Reabrir'}</span>
                                                            ) : (
                                                                'Pendiente'
                                                            )}
                                                        </button>

                                                        {/* Edit pending maturity */}
                                                        {!isPaid && !m.expenseId && (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleStartEdit(m)}
                                                                className="touch-target w-10 h-10 rounded-lg text-slate-500 dark:text-slate-400 hover:text-[var(--accent)] hover:bg-[var(--wash)] transition-colors"
                                                                title="Editar vencimiento"
                                                                aria-label="Editar vencimiento"
                                                            >
                                                                <Pencil size={15} />
                                                            </button>
                                                        )}

                                                        {/* Convert to real expense (only if pending) */}
                                                        {!isPaid && (
                                                            <button
                                                                onClick={() => handleConvertToExpense(m)}
                                                                className="touch-target min-h-[40px] px-3 py-1.5 bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 rounded-lg border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-200 font-bold text-xs transition-all flex items-center gap-1"
                                                                title="Registrar como Gasto Real"
                                                            >
                                                                <span>Registrar pago</span> <ArrowRight size={12} />
                                                            </button>
                                                        )}

                                                        {/* Delete whole pending series */}
                                                        {!isPaid && !m.expenseId && m.seriesId && (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleDeleteSeries(m.seriesId)}
                                                                className="min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-bold text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                                                            >
                                                                Eliminar serie
                                                            </button>
                                                        )}

                                                        {/* Delete */}
                                                        <button
                                                            hidden={!!m.expenseId} onClick={() => handleDelete(m.id)}
                                                            className="touch-target w-10 h-10 rounded-lg text-slate-500 dark:text-slate-400 hover:text-red-500 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                                                            title="Eliminar vencimiento"
                                                            aria-label="Eliminar vencimiento"
                                                        >
                                                            <Trash2 size={16} />
                                                        </button>
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}

                                    {getDayMaturities(selectedDay).length === 0 && (
                                        <p className="text-center text-slate-400 dark:text-slate-500 text-sm italic py-4 font-sans">
                                            Sin vencimientos para este día.
                                        </p>
                                    )}
                                </div>

                                {/* Add / edit form */}
                                <form onSubmit={handleSaveMaturity} className="bg-slate-50/90 dark:bg-slate-800/90 p-4 sm:p-5 rounded-xl border border-slate-200/80 dark:border-slate-700 space-y-3 font-sans">
                                    <div className="flex items-center justify-between gap-2">
                                        <p className="text-[11px] font-bold uppercase tracking-widest text-teal-800 dark:text-teal-300">
                                            {editingMaturityId ? 'Editar vencimiento' : 'Nuevo vencimiento'}
                                        </p>
                                        {editingMaturityId && (
                                            <button
                                                type="button"
                                                className="text-xs font-bold underline text-[var(--accent)]"
                                                onClick={() => resetForm(selectedDay)}
                                            >
                                                Cancelar edición
                                            </button>
                                        )}
                                    </div>

                                    <input
                                        required
                                        aria-label="Nombre del servicio"
                                        className="w-full bg-transparent border-b-2 border-slate-300 dark:border-slate-600 font-semibold text-base text-slate-700 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-500 focus:outline-none min-h-[40px] py-1"
                                        placeholder="Nombre del servicio (ej: Luz)"
                                        value={formData.service}
                                        onChange={e => setFormData({ ...formData, service: e.target.value })}
                                        autoFocus
                                    />

                                    <div className="grid grid-cols-2 gap-2">
                                        <input
                                            required
                                            type="number"
                                            aria-label="Monto del vencimiento"
                                            className="w-full bg-transparent border-b-2 border-slate-300 dark:border-slate-600 font-bold text-slate-700 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-500 focus:outline-none text-base min-h-[40px] py-1 tabular-nums"
                                            placeholder="$0.00"
                                            value={formData.amount}
                                            min="0.01"
                                            step="0.01"
                                            onChange={e => setFormData({ ...formData, amount: e.target.value })}
                                        />
                                        <select
                                            aria-label="Tipo de vencimiento"
                                            className="w-full bg-transparent border-b-2 border-slate-300 dark:border-slate-600 text-sm font-semibold text-slate-700 dark:text-slate-100 dark:bg-slate-800 focus:outline-none min-h-[40px] py-1"
                                            value={formData.type}
                                            onChange={e => setFormData({ ...formData, type: e.target.value })}
                                        >
                                            {EXPENSE_TYPES.map(t => (
                                                <option key={t.id} value={t.id} className="dark:bg-slate-800">{t.label}</option>
                                            ))}
                                        </select>
                                    </div>

                                    {editingMaturityId && (
                                        <input
                                            required
                                            type="date"
                                            aria-label="Fecha del vencimiento"
                                            min={selectedMonth + '-01'}
                                            max={lastDate(selectedMonth)}
                                            className="w-full bg-transparent border-b-2 border-slate-300 dark:border-slate-600 text-sm font-semibold text-slate-700 dark:text-slate-100 focus:outline-none min-h-[40px] py-1"
                                            value={formData.date}
                                            onChange={e => setFormData({ ...formData, date: e.target.value })}
                                        />
                                    )}

                                    {!editingMaturityId && (
                                        <div className="space-y-2 pt-1">
                                            <div className="grid grid-cols-2 gap-2">
                                                <select
                                                    aria-label="Frecuencia del vencimiento"
                                                    className="w-full bg-transparent border-b-2 border-slate-300 dark:border-slate-600 text-sm font-semibold text-slate-700 dark:text-slate-100 dark:bg-slate-800 focus:outline-none min-h-[40px] py-1"
                                                    value={repeatMode}
                                                    onChange={e => setRepeatMode(e.target.value)}
                                                >
                                                    <option value="once" className="dark:bg-slate-800">Una vez</option>
                                                    <option value="monthly" className="dark:bg-slate-800">Repetir cada mes</option>
                                                </select>
                                                {repeatMode === 'monthly' && (
                                                    <input
                                                        required
                                                        type="number"
                                                        min="2"
                                                        max="60"
                                                        aria-label="Cantidad de meses"
                                                        placeholder="Meses"
                                                        className="w-full bg-transparent border-b-2 border-slate-300 dark:border-slate-600 font-bold text-slate-700 dark:text-slate-100 focus:outline-none text-sm min-h-[40px] py-1 tabular-nums"
                                                        value={repeatCount}
                                                        onChange={e => setRepeatCount(e.target.value)}
                                                    />
                                                )}
                                            </div>
                                            {repeatMode === 'monthly' && (
                                                <p className="text-xs text-slate-500 dark:text-slate-400 leading-snug">
                                                    Se programará el día {selectedDay} (o último día del mes) durante {repeatCount || '—'} meses. Podés editar cada mes o eliminar toda la serie.
                                                </p>
                                            )}
                                        </div>
                                    )}

                                    <button
                                        type="submit"
                                        className="w-full min-h-[44px] bg-indigo-600 text-white rounded-xl py-2 font-bold text-base hover:bg-slate-700 dark:hover:bg-indigo-500 active:scale-[0.99] transition-all mt-2 shadow-sm"
                                    >
                                        {editingMaturityId ? 'Guardar cambios' : repeatMode === 'monthly' ? 'Programar vencimientos' : 'Guardar vencimiento'}
                                    </button>
                                </form>

                            </div>
                        </m.div>
                    </div>
                )}
            </AnimatePresence>
        </div>
    );
};

export default Calendar;
