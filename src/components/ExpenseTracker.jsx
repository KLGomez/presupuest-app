import { defaultDate, lastDate, sumAmounts } from '../utils/planner';
import { useMemo, useState, useRef } from 'react';
import { usePlanner } from '../context/PlannerContext';
import { useFeedback } from '../context/FeedbackContext';
import { EXPENSE_TYPES, PAYMENT_METHODS, paymentMethodLabel } from '../utils/constants';
import { formatCurrency, formatDate } from '../utils/formatters';
import { applyParsedExpense, compressReceiptImage, requestAiAssistant } from '../utils/ai';
import { Camera, LoaderCircle, Sparkles, Trash2 } from 'lucide-react';
import { m, AnimatePresence } from 'framer-motion';

const ExpenseTracker = ({ onClose, userId = null }) => {
    const { categories, cards, editExpense, addExpense, setFilterType, data, deleteExpense, expenseToPrefill, selectedMonth } = usePlanner();
    const { confirm } = useFeedback();

    const bill = expenseToPrefill;
    const initial = {
        amount: bill?.amount ?? '',
        description: bill?.service ?? '',
        paymentMethod: bill?.paymentMethod || (bill?.card ? 'credit' : ''),
        card: bill?.card || '', goalId: '',
        categoryId: bill?.categoryId || (bill && categories.some(c => c.id === 'other') ? 'other' : categories[0].id),
        type: bill?.type || EXPENSE_TYPES[0].id,
        date: bill?.date || defaultDate(selectedMonth),
    };
    const [formData, setFormData] = useState(initial);

    const formRef = useRef(null);
    const receiptInputRef = useRef(null);
    const [feedback,setFeedback] = useState('');
    const [aiText, setAiText] = useState('');
    const [aiBusy, setAiBusy] = useState('');
    const [aiNotice, setAiNotice] = useState('');
    const [aiError, setAiError] = useState('');
    const [editing, setEditing] = useState(null);
    const [mode, setMode] = useState('once');
    const [count, setCount] = useState('2');
    const [search, setSearch] = useState('');
    const [categoryFilter, setCategoryFilter] = useState('all');
    const [cardFilter, setCardFilter] = useState('all');
    const [authorFilter, setAuthorFilter] = useState('all');

    const normalizeText = (value = '') =>
        String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

    function reset() {
        setEditing(null);
        setMode('once');
        setCount('2');
        setAiNotice('');
        setAiError('');
        setFormData(initial);
    }

    function applyAiResult(rawParsed, sourceLabel) {
        const applied = applyParsedExpense(rawParsed, {
            categories,
            cards,
            selectedMonth,
            fallbackDate: defaultDate(selectedMonth),
        });
        setFormData(prev => ({
            ...prev,
            ...applied.formPatch,
            amount: applied.formPatch.amount || prev.amount,
            description: applied.formPatch.description || prev.description,
        }));
        setMode(applied.mode);
        setCount(applied.count);
        setFeedback('');
        const extra = applied.note ? ` ${applied.note}` : '';
        setAiNotice(`${sourceLabel} (confianza ${applied.confidence}). Revisá los campos y tocá Guardar gasto.${extra}`);
    }

    async function handleAiParse() {
        const text = aiText.trim();
        if (!text || !userId) return;
        setAiBusy('text');
        setAiError('');
        setAiNotice('');
        try {
            const res = await requestAiAssistant('parse-expense', {
                text,
                today: defaultDate(selectedMonth),
                selectedMonth,
                categories: categories.map(c => ({ id: c.id, name: c.name })),
                cards,
            });
            applyAiResult(res?.data, 'Completado con IA');
            setAiText('');
        } catch (err) {
            setAiError(err?.message && err.message.length < 180 ? err.message : 'No se pudo interpretar el gasto.');
        } finally {
            setAiBusy('');
        }
    }

    async function handleReceiptFile(event) {
        const file = event.target.files?.[0];
        event.target.value = '';
        if (!file || !userId) return;
        setAiBusy('image');
        setAiError('');
        setAiNotice('');
        try {
            const compressed = await compressReceiptImage(file);
            const res = await requestAiAssistant('scan-receipt', {
                ...compressed,
                today: defaultDate(selectedMonth),
                categories: categories.map(c => ({ id: c.id, name: c.name })),
                cards,
            });
            applyAiResult(res?.data, 'Ticket analizado con IA');
        } catch (err) {
            setAiError(err?.message && err.message.length < 180 ? err.message : 'No se pudo leer el ticket.');
        } finally {
            setAiBusy('');
        }
    }

    const handleSubmit = (e) => {
        e.preventDefault();
        const paymentMethod = formData.paymentMethod || '';
        const fields = {
            ...formData,
            paymentMethod,
            card: paymentMethod === 'credit' ? (formData.card || '') : '',
            amount: Number(formData.amount),
            description: formData.description.trim(),
            goalId: formData.type === 'savings' ? formData.goalId : '',
            ...(bill ? { maturityId: bill.id, sequence: bill.sequence, seriesId: bill.seriesId } : {}),
        };
        if (editing ? !editExpense(editing, fields) : !addExpense(fields, mode, Number(count))) return;
        setFeedback(editing ? 'Cambios guardados' : 'Gasto registrado');
        if (data.filterType !== 'all' && data.filterType !== fields.type) setFilterType('all');
        if (bill) onClose();
        else reset();
    };

    const getCategory = (id) => categories.find(c => c.id === id) || { name: 'Sin categoría', color: '#94a3b8' };

    const availableCards = useMemo(
        () => [...new Set([...cards, ...data.expenses.map(e => e.card).filter(Boolean)])],
        [cards, data.expenses]
    );
    const availableAuthors = useMemo(
        () => [...new Set(data.expenses.map(e => e.addedBy).filter(Boolean))],
        [data.expenses]
    );
    const query = normalizeText(search.trim());
    const hasActiveFilters = Boolean(
        query || categoryFilter !== 'all' || cardFilter !== 'all' || authorFilter !== 'all' || data.filterType !== 'all'
    );

    const filteredExpenses = data.expenses.filter(e => {
        if (data.filterType !== 'all' && e.type !== data.filterType) return false;
        if (categoryFilter !== 'all' && e.categoryId !== categoryFilter) return false;
        if (cardFilter !== 'all' && (e.card || '') !== cardFilter) return false;
        if (authorFilter !== 'all' && (e.addedBy || '') !== authorFilter) return false;
        if (query) {
            const haystack = normalizeText([
                e.description,
                e.card,
                paymentMethodLabel(e),
                e.sequence,
                getCategory(e.categoryId).name,
                e.addedBy,
            ].filter(Boolean).join(' '));
            if (!haystack.includes(query)) return false;
        }
        return true;
    });
    const filteredTotal = sumAmounts(filteredExpenses);
    const clearFilters = () => {
        setSearch('');
        setCategoryFilter('all');
        setCardFilter('all');
        setAuthorFilter('all');
        if (data.filterType !== 'all') setFilterType('all');
    };

    return (
        <div className="space-y-6">
            {/* Form */}
            <form ref={formRef} onChange={()=>setFeedback('')} onSubmit={handleSubmit} className="bg-white dark:bg-slate-900/90 rounded-2xl shadow-md p-4 sm:p-6 space-y-4 border border-slate-100 dark:border-slate-800 transition-colors">
                <h3 className="font-hand font-bold text-lg text-slate-700 dark:text-slate-100 pb-2 border-b border-dashed border-slate-200 dark:border-slate-800">
                    {editing ? 'Editar gasto' : bill ? 'Confirmar pago' : 'Nuevo gasto'} · {new Date(selectedMonth+'-01T00:00:00').toLocaleDateString('es-AR',{month:'long',year:'numeric'})}
                </h3>

                {!editing && !bill && (
                    <div className="ai-quick-box">
                        <div className="ai-quick-head">
                            <span className="ai-quick-title">
                                <Sparkles size={14} aria-hidden="true" />
                                Carga rápida con IA
                            </span>
                            {userId && (
                                <button
                                    type="button"
                                    className="ai-scan-btn"
                                    disabled={Boolean(aiBusy)}
                                    onClick={() => receiptInputRef.current?.click()}
                                >
                                    {aiBusy === 'image' ? (
                                        <><LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> Leyendo…</>
                                    ) : (
                                        <><Camera size={14} aria-hidden="true" /> Escanear ticket</>
                                    )}
                                </button>
                            )}
                            <input
                                ref={receiptInputRef}
                                type="file"
                                accept="image/*"
                                capture="environment"
                                className="hidden"
                                aria-label="Subir foto de ticket o factura"
                                onChange={handleReceiptFile}
                            />
                        </div>
                        {userId ? (
                            <>
                                <div className="ai-quick-row">
                                    <input
                                        type="text"
                                        aria-label="Describir gasto en lenguaje natural"
                                        className="planner-input flex-1 min-w-0 text-sm"
                                        placeholder="Ej: 42.500 Farmacity con débito ayer"
                                        value={aiText}
                                        disabled={Boolean(aiBusy)}
                                        onChange={e => setAiText(e.target.value)}
                                        onKeyDown={e => {
                                            if (e.key === 'Enter') {
                                                e.preventDefault();
                                                handleAiParse();
                                            }
                                        }}
                                    />
                                    <button
                                        type="button"
                                        className="ai-complete-btn"
                                        disabled={Boolean(aiBusy) || !aiText.trim()}
                                        onClick={handleAiParse}
                                    >
                                        {aiBusy === 'text' ? <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> : 'Completar'}
                                    </button>
                                </div>
                                {aiNotice && <p role="status" className="ai-notice">{aiNotice}</p>}
                                {aiError && <p role="alert" className="ai-error">{aiError}</p>}
                            </>
                        ) : (
                            <p className="ai-offline-hint">Iniciá sesión para completar gastos por texto o escaneo de tickets con IA.</p>
                        )}
                    </div>
                )}

                <div className="grid grid-cols-2 gap-3 sm:gap-4">
                    <div>
                        <label className="block text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wide mb-1 font-sans">{mode === 'installments' ? 'Total de compra' : 'Monto'}</label>
                        <div className="input-currency-wrapper w-full">
                            <span className="input-currency-symbol font-sans font-bold text-lg">$</span>
                            <input
                                type="number" aria-label="Monto"
                                value={formData.amount}
                                onChange={e => setFormData({ ...formData, amount: e.target.value })}
                                placeholder="0.00"
                                className="input-currency text-xl min-h-[44px]"
                                autoFocus
                                required
                                min={mode === "installments" ? Math.max(1, Number(count)) / 100 : 0.01}
                                step="0.01"
                            />
                        </div>
                    </div>
                    <div>
                        <label className="block text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wide mb-1 font-sans">Fecha</label>
                        <input
                            type="date" aria-label="Fecha" min={selectedMonth + "-01"} max={lastDate(selectedMonth)}
                            value={formData.date}
                            onChange={e => setFormData({ ...formData, date: e.target.value })}
                            className="w-full border-b-2 border-slate-200 dark:border-slate-700 bg-transparent focus:border-indigo-500 outline-none font-sans font-semibold text-base py-1.5 min-h-[44px] text-slate-700 dark:text-slate-100"
                            required
                        />
                    </div>
                </div>

                <div>
                    <label className="block text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wide mb-1 font-sans">Concepto</label>
                    <input
                        type="text"
                        value={formData.description}
                        onChange={e => setFormData({ ...formData, description: e.target.value })}
                        placeholder="Ej: Supermercado o Café"
                        className="w-full border-b-2 border-slate-200 dark:border-slate-700 bg-transparent focus:border-indigo-500 outline-none font-sans font-semibold text-base sm:text-lg py-1.5 min-h-[44px] text-slate-700 dark:text-slate-100"
                        required
                    />
                </div>

                <div className="grid grid-cols-2 gap-3 sm:gap-4">
                    <div>
                        <label className="block text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wide mb-1 font-sans">Categoría</label>
                        <select
                            aria-label="Categoría"
                            value={formData.categoryId}
                            onChange={e => setFormData({ ...formData, categoryId: e.target.value })}
                            className="w-full border-2 border-slate-200 dark:border-slate-700 rounded-xl p-2.5 min-h-[44px] bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-100 focus:border-indigo-500 outline-none font-sans font-semibold text-sm"
                        >
                            {categories.map(cat => (
                                <option key={cat.id} value={cat.id} className="dark:bg-slate-800">{cat.name}</option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="block text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wide mb-1 font-sans">Tipo</label>
                        <select
                            aria-label="Tipo"
                            value={formData.type}
                            onChange={e => setFormData({ ...formData, type: e.target.value })}
                            className="w-full border-2 border-slate-200 dark:border-slate-700 rounded-xl p-2.5 min-h-[44px] bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-100 focus:border-indigo-500 outline-none font-sans font-semibold text-sm"
                        >
                            {EXPENSE_TYPES.map(type => (
                                <option key={type.id} value={type.id} className="dark:bg-slate-800">{type.label}</option>
                            ))}
                        </select>
                    </div>
                </div>

                <div className="space-y-3 font-sans text-sm">
                    <label className="block">Medio de pago
                        <select className="planner-input w-full" value={formData.paymentMethod || ''} onChange={e => {
                            const nextMethod = e.target.value;
                            if (nextMethod !== 'credit') {
                                setFormData({...formData, paymentMethod: nextMethod, card: ''});
                                if (mode === 'installments') setMode('once');
                            } else {
                                const autoCard = !formData.card && cards.length === 1 ? cards[0] : formData.card;
                                setFormData({...formData, paymentMethod: 'credit', card: autoCard || ''});
                            }
                        }}>
                            <option value="">Sin especificar</option>
                            {PAYMENT_METHODS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
                        </select>
                    </label>
                    {formData.paymentMethod === 'credit' && (
                        (cards.length > 0 || formData.card) ? (
                            <label className="block">Tarjeta de crédito
                                <select className="planner-input w-full" value={formData.card || ''} onChange={e => {
                                    setFormData({...formData, card: e.target.value});
                                    if (!e.target.value && mode === 'installments') setMode('once');
                                }}>
                                    <option value="">Sin tarjeta específica</option>
                                    {[...new Set([...cards, formData.card].filter(Boolean))].map(card => <option key={card}>{card}</option>)}
                                </select>
                            </label>
                        ) : (
                            <p className="text-xs opacity-80">Agregá el alias de tu tarjeta en Planificación para llevar su resumen y dividir en cuotas.</p>
                        )
                    )}
                    {formData.type === 'savings' && mode === 'once' && <label className="block">Meta del mes
                        <select className="planner-input w-full" value={formData.goalId || ''} onChange={e => setFormData({...formData, goalId:e.target.value})}>
                            <option value="">Sin meta</option>
                            {data.goals.map(goal => <option key={goal.id} value={goal.id}>{goal.name}</option>)}
                        </select>
                    </label>}
                    {!editing && !bill && <label className="block">Frecuencia
                        <select className="planner-input w-full" value={mode} onChange={e => {
                            setMode(e.target.value);
                            if (e.target.value !== 'once') setFormData({...formData,goalId:''});
                        }}>
                            <option value="once">Una vez</option>
                            <option value="monthly">Repetir cada mes</option>
                            <option value="installments" disabled={!formData.card}>Dividir en cuotas con tarjeta</option>
                        </select>
                    </label>}
                    {mode !== 'once' && <>
                        <label className="block">Cantidad de meses, incluido el actual
                            <input className="planner-input w-full" type="number" required min="2" max="60" value={count} onChange={e => setCount(e.target.value)} />
                        </label>
                        <p>{mode === 'monthly' ? 'Ingresá el monto mensual.' : 'Ingresá el total de la compra, incluidos los intereses.'} El primer pago se descuenta ahora y los demás quedan pendientes en el calendario. Cada pago se edita y elimina por separado.</p>
                    </>}
                    {editing && <button type="button" className="underline" onClick={reset}>Cancelar edición</button>}
                </div>
                <button disabled={mode === 'installments' && !formData.card}
                    type="submit"
                    className="w-full min-h-[48px] px-6 py-3.5 bg-indigo-600 dark:bg-indigo-500 text-white font-bold font-sans text-base rounded-xl shadow-md hover:bg-indigo-700 dark:hover:bg-indigo-600 active:scale-[0.99] transition-all"
                >
                    {editing ? 'Guardar cambios' : bill ? 'Confirmar y registrar pago' : 'Guardar gasto'}
                </button>
                {feedback && <p role="status" className="text-center text-sm font-bold text-emerald-700 dark:text-emerald-300">{feedback}</p>}
            </form>

            {/* Expense List */}
            <div className="space-y-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2 px-1 font-sans">
                    <h3 className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                        {hasActiveFilters
                            ? `Mostrando ${filteredExpenses.length} de ${data.expenses.length} · ${formatCurrency(filteredTotal)}`
                            : `Últimos gastos (${filteredExpenses.length})`}
                    </h3>
                    {hasActiveFilters && (
                        <button
                            type="button"
                            onClick={clearFilters}
                            className="text-xs font-bold text-[var(--accent)] underline"
                        >
                            Limpiar filtros
                        </button>
                    )}
                </div>
                {data.expenses.length > 0 && (
                    <div className="space-y-2 font-sans">
                        <input
                            type="search"
                            aria-label="Buscar movimientos"
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            placeholder="Buscar concepto, tarjeta o persona…"
                            className="planner-input w-full text-sm"
                        />
                        <div className="flex flex-wrap gap-2">
                            <select
                                aria-label="Filtrar por categoría"
                                value={categoryFilter}
                                onChange={e => setCategoryFilter(e.target.value)}
                                className="planner-input flex-1 min-w-[130px] text-sm"
                            >
                                <option value="all">Todas las categorías</option>
                                {categories.map(cat => (
                                    <option key={cat.id} value={cat.id}>{cat.name}</option>
                                ))}
                            </select>
                            {availableCards.length > 0 && (
                                <select
                                    aria-label="Filtrar por tarjeta"
                                    value={cardFilter}
                                    onChange={e => setCardFilter(e.target.value)}
                                    className="planner-input flex-1 min-w-[130px] text-sm"
                                >
                                    <option value="all">Todas las tarjetas</option>
                                    {availableCards.map(card => (
                                        <option key={card} value={card}>{card}</option>
                                    ))}
                                </select>
                            )}
                            {availableAuthors.length > 0 && (
                                <select
                                    aria-label="Filtrar por persona"
                                    value={authorFilter}
                                    onChange={e => setAuthorFilter(e.target.value)}
                                    className="planner-input flex-1 min-w-[130px] text-sm"
                                >
                                    <option value="all">Todas las personas</option>
                                    {availableAuthors.map(person => (
                                        <option key={person} value={person}>{person}</option>
                                    ))}
                                </select>
                            )}
                        </div>
                    </div>
                )}
                <AnimatePresence>
                    {filteredExpenses.length === 0 ? (
                        <div className="bg-white dark:bg-slate-900/90 rounded-xl shadow-md p-8 text-center border border-slate-100 dark:border-slate-800">
                            <p className="font-hand font-bold text-lg text-slate-400 dark:text-slate-500">
                                {data.expenses.length > 0 ? 'Sin resultados para estos filtros' : 'Sin gastos registrados'}
                            </p>
                        </div>
                    ) : (
                        filteredExpenses.map((expense, i) => {
                            const cat = getCategory(expense.categoryId);
                            const expType = EXPENSE_TYPES.find(t => t.id === expense.type);
                            const methodLabel = paymentMethodLabel(expense);
                            return (
                                <m.div
                                    key={expense.id}
                                    initial={{ opacity: 0, x: -10 }}
                                    animate={{ opacity: 1, x: 0 }}
                                    exit={{ opacity: 0, scale: 0.95 }}
                                    transition={{ delay: i * 0.03 }}
                                    className="bg-white dark:bg-slate-800/80 rounded-xl shadow-sm p-3.5 sm:p-4 flex items-center justify-between border border-slate-100 dark:border-slate-700/60 group transition-colors"
                                >
                                    <div className="flex items-center gap-3 min-w-0">
                                        <div
                                            className="w-10 h-10 rounded-full flex items-center justify-center text-white text-xs font-bold flex-shrink-0 shadow-xs"
                                            style={{ backgroundColor: cat.color }}
                                        >
                                            {cat.name[0]}
                                        </div>
                                        <div className="min-w-0">
                                            <p className="font-sans font-bold text-base text-slate-700 dark:text-slate-100 truncate">
                                                {[expense.description, expense.sequence].filter(Boolean).join(' · ')}
                                            </p>
                                            <p className="text-xs text-slate-500 dark:text-slate-400 font-sans font-bold uppercase tracking-wide">
                                                {cat.name} • {expType?.label} • {formatDate(expense.date)}{methodLabel ? ` • ${methodLabel}` : ''}{expense.addedBy ? ` • ${expense.addedBy}` : ''}
                                            </p>
                                        </div>
                                    </div>
                                    <div className="flex items-center flex-wrap justify-end gap-2 max-w-[55%] ml-2">
                                        <span className="font-sans font-bold text-base text-slate-800 dark:text-slate-100 tabular-nums">
                                            {formatCurrency(expense.amount)}
                                        </span>
                                        {!bill && <button className="text-sm text-indigo-600 dark:text-indigo-300 py-3" onClick={() => {
                                            setFeedback('');
                                            setEditing(expense.id);
                                            setMode('once');
                                            setFormData({...initial, ...expense, paymentMethod: expense.paymentMethod || (expense.card ? 'credit' : '')});
                                            formRef.current.scrollIntoView({block:'start'});
                                        }}>Editar</button>}
                                        <button
                                            onClick={async () => {
                                                const ok = await confirm({
                                                    title: 'Eliminar gasto',
                                                    message: expense.maturityId ? '¿Eliminar el gasto y volver a dejar pendiente el vencimiento?' : '¿Eliminar este gasto?',
                                                    confirmLabel: 'Eliminar',
                                                    tone: 'danger',
                                                });
                                                if (ok && deleteExpense(expense.id) && editing === expense.id) reset();
                                            }}
                                            className="touch-target rounded-full text-slate-500 dark:text-slate-400 hover:text-red-500 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors opacity-100 md:opacity-0 md:group-hover:opacity-100"
                                            aria-label="Eliminar gasto"
                                        >
                                            <Trash2 size={16} />
                                        </button>
                                    </div>
                                </m.div>
                            );
                        })
                    )}
                </AnimatePresence>
            </div>
        </div>
    );
};

export default ExpenseTracker;
