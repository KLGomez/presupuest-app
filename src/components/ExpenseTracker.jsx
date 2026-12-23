import { defaultDate, lastDate, newId, savingsPortion, sumAmounts } from '../utils/planner';
import { useMemo, useState, useRef } from 'react';
import { usePlannerActions, usePlannerState, usePlannerUi } from '../context/PlannerContext';
import { useFeedback } from '../context/FeedbackContext';
import { EXPENSE_TYPES, PAYMENT_METHODS, paymentMethodLabel } from '../utils/constants';
import { formatCurrency, formatDate } from '../utils/formatters';
import { applyParsedExpense, requestAiAssistant } from '../utils/ai';
import { CheckCircle2, LoaderCircle, Plus, Sparkles, Split, Trash2, X } from 'lucide-react';
import { m, AnimatePresence } from 'framer-motion';

const toCents = value => Math.round((Number(value) || 0) * 100);
const makeSplitRow = (method = 'cash', amount = '', card = '') => ({ id: newId(), method, card, amount });

const ExpenseTracker = ({ onClose, userId = null }) => {
    const { categories, cards, data, selectedMonth } = usePlannerState();
    const { editExpense, addExpense, deleteExpense } = usePlannerActions();
    const { filterType, setFilterType, expenseToPrefill } = usePlannerUi();
    const { confirm, toast } = useFeedback();

    const bill = expenseToPrefill;
    const initial = {
        amount: bill?.amount ?? '',
        description: bill?.service ?? '',
        paymentMethod: bill?.paymentMethod || (bill?.card ? 'credit' : ''),
        card: bill?.card || '', goalId: '',
        fromSavings: false,
        categoryId: bill?.categoryId || (bill && categories.some(c => c.id === 'other') ? 'other' : categories[0].id),
        type: bill?.type || EXPENSE_TYPES[0].id,
        date: bill?.date || defaultDate(selectedMonth),
    };
    const [formData, setFormData] = useState(initial);
    const [useSplit, setUseSplit] = useState(false);
    const [payments, setPayments] = useState(() => [
        makeSplitRow('cash', ''),
        makeSplitRow('transfer', ''),
    ]);

    const formRef = useRef(null);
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
        setUseSplit(false);
        setPayments([makeSplitRow('cash', ''), makeSplitRow('transfer', '')]);
        setAiNotice('');
        setAiError('');
        setFormData(initial);
    }

    const totalCents = toCents(formData.amount);
    const splitSumCents = useSplit ? payments.reduce((sum, p) => sum + toCents(p.amount), 0) : 0;
    const splitDiffCents = totalCents - splitSumCents;
    const splitHasSavings = useSplit && payments.some(p => p.method === 'savings');
    const splitValid = !useSplit || (
        payments.length >= 2
        && totalCents > 0
        && splitDiffCents === 0
        && payments.every(p => p.method && Number(p.amount) > 0)
    );
    const showGoalPicker = mode === 'once' && data.goals.length > 0 && (
        formData.type === 'savings'
        || (!useSplit && (formData.fromSavings || formData.paymentMethod === 'savings'))
        || splitHasSavings
    );

    const toggleSplitMode = () => {
        if (!useSplit) {
            const existingMethod = formData.paymentMethod || (formData.card ? 'credit' : (formData.fromSavings ? 'savings' : 'cash'));
            const firstAmount = formData.amount ? String(formData.amount) : '';
            setMode('once');
            setUseSplit(true);
            setFormData(prev => ({ ...prev, fromSavings: false }));
            setPayments([
                makeSplitRow(existingMethod, firstAmount, existingMethod === 'credit' ? (formData.card || '') : ''),
                makeSplitRow(existingMethod === 'transfer' ? 'cash' : 'transfer', ''),
            ]);
        } else {
            const first = payments[0];
            setUseSplit(false);
            setFormData(prev => ({
                ...prev,
                paymentMethod: first?.method || '',
                card: first?.method === 'credit' ? (first?.card || '') : '',
                fromSavings: first?.method === 'savings',
            }));
        }
    };

    const updateSplitRow = (id, patch) => {
        setPayments(list => list.map(row => {
            if (row.id !== id) return row;
            const next = { ...row, ...patch };
            if (next.method !== 'credit') next.card = '';
            else if (patch.method === 'credit' && !next.card && cards.length === 1) next.card = cards[0];
            return next;
        }));
    };

    const fillRemainingInRow = (id) => {
        const othersCents = payments
            .filter(p => p.id !== id)
            .reduce((sum, p) => sum + toCents(p.amount), 0);
        const remainingCents = totalCents - othersCents;
        if (remainingCents > 0) {
            updateSplitRow(id, { amount: String(remainingCents / 100) });
        }
    };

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
            fromSavings: Boolean(applied.formPatch.fromSavings),
        }));
        if (applied.formPatch.fromSavings) setUseSplit(false);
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

    const handleSubmit = (e) => {
        e.preventDefault();
        if (useSplit && !splitValid) return;
        const normalizedPayments = useSplit
            ? payments.map(p => ({
                method: p.method,
                amount: Math.round(Number(p.amount) * 100) / 100,
                ...(p.method === 'credit' && p.card ? { card: p.card } : {}),
            }))
            : null;
        const paymentMethod = useSplit ? '' : (formData.paymentMethod || '');
        const fromSavings = useSplit ? false : (formData.type !== 'savings' && (Boolean(formData.fromSavings) || paymentMethod === 'savings'));
        const canLinkGoal = formData.type === 'savings' || fromSavings || splitHasSavings;
        const fields = {
            ...formData,
            paymentMethod,
            card: !useSplit && paymentMethod === 'credit' ? (formData.card || '') : '',
            fromSavings,
            amount: Number(formData.amount),
            description: formData.description.trim(),
            goalId: canLinkGoal ? formData.goalId : '',
            ...(normalizedPayments ? { payments: normalizedPayments } : {}),
            ...(bill ? { maturityId: bill.id, sequence: bill.sequence, seriesId: bill.seriesId } : {}),
        };
        if (editing ? !editExpense(editing, fields) : !addExpense(fields, mode, Number(count))) return;
        const msg = editing
            ? 'Cambios guardados.'
            : bill
                ? `Pago registrado · ${fields.description}`
                : mode !== 'once'
                    ? `Gasto programado (${count} meses)`
                    : `Gasto registrado · ${formatCurrency(fields.amount)}`;
        setFeedback(msg);
        toast(msg, { tone: 'success', duration: 3500 });
        if (filterType !== 'all' && filterType !== fields.type) setFilterType('all');
        if (bill) onClose();
        else reset();
    };

    const getCategory = (id) => categories.find(c => c.id === id) || { name: 'Sin categoría', color: '#94a3b8' };

    const availableCards = useMemo(
        () => [...new Set([
            ...cards,
            ...data.expenses.flatMap(e => [
                e.card,
                ...(Array.isArray(e.payments) ? e.payments.map(p => p.card) : []),
            ]).filter(Boolean),
        ])],
        [cards, data.expenses]
    );
    const availableAuthors = useMemo(
        () => [...new Set(data.expenses.map(e => e.addedBy).filter(Boolean))],
        [data.expenses]
    );
    const query = normalizeText(search.trim());
    const hasActiveFilters = Boolean(
        query || categoryFilter !== 'all' || cardFilter !== 'all' || authorFilter !== 'all' || filterType !== 'all'
    );

    const filteredExpenses = data.expenses.filter(e => {
        if (filterType !== 'all' && e.type !== filterType) return false;
        if (categoryFilter !== 'all' && e.categoryId !== categoryFilter) return false;
        if (cardFilter !== 'all') {
            const hasCard = e.card === cardFilter
                || (Array.isArray(e.payments) && e.payments.some(p => p.card === cardFilter));
            if (!hasCard) return false;
        }
        if (authorFilter !== 'all' && (e.addedBy || '') !== authorFilter) return false;
        if (query) {
            const splitCards = Array.isArray(e.payments) ? e.payments.map(p => p.card).filter(Boolean) : [];
            const haystack = normalizeText([
                e.description,
                e.card,
                ...splitCards,
                paymentMethodLabel(e),
                savingsPortion(e) > 0 ? 'ahorros' : '',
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
        if (filterType !== 'all') setFilterType('all');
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
                            <p className="ai-offline-hint">Iniciá sesión para completar gastos escribiendo en lenguaje natural con IA.</p>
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
                            onChange={e => {
                                const nextType = e.target.value;
                                setFormData(prev => ({
                                    ...prev,
                                    type: nextType,
                                    fromSavings: nextType === 'savings' ? false : prev.fromSavings,
                                    goalId: nextType === 'savings' || prev.fromSavings ? prev.goalId : '',
                                }));
                                if (nextType === 'savings' && useSplit) setUseSplit(false);
                            }}
                            className="w-full border-2 border-slate-200 dark:border-slate-700 rounded-xl p-2.5 min-h-[44px] bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-100 focus:border-indigo-500 outline-none font-sans font-semibold text-sm"
                        >
                            {EXPENSE_TYPES.map(type => (
                                <option key={type.id} value={type.id} className="dark:bg-slate-800">{type.label}</option>
                            ))}
                        </select>
                    </div>
                </div>

                <div className="space-y-3 font-sans text-sm">
                    {!useSplit ? (
                        <>
                            <label className="block">Medio de pago
                                <select className="planner-input w-full" aria-label="Medio de pago" value={formData.paymentMethod || ''} onChange={e => {
                                    const nextMethod = e.target.value;
                                    if (nextMethod !== 'credit') {
                                        setFormData({
                                            ...formData,
                                            paymentMethod: nextMethod,
                                            card: '',
                                            fromSavings: nextMethod === 'savings' ? true : formData.fromSavings,
                                        });
                                        if (mode === 'installments') setMode('once');
                                    } else {
                                        const autoCard = !formData.card && cards.length === 1 ? cards[0] : formData.card;
                                        setFormData({ ...formData, paymentMethod: 'credit', card: autoCard || '' });
                                    }
                                }}>
                                    <option value="">Sin especificar</option>
                                    {PAYMENT_METHODS.map(method => <option key={method.id} value={method.id}>{method.label}</option>)}
                                </select>
                            </label>
                            {formData.paymentMethod === 'credit' && (
                                (cards.length > 0 || formData.card) ? (
                                    <label className="block">Tarjeta de crédito
                                        <select className="planner-input w-full" aria-label="Tarjeta de crédito" value={formData.card || ''} onChange={e => {
                                            setFormData({ ...formData, card: e.target.value });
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
                            {formData.type !== 'savings' && (
                                <label className="savings-toggle-row">
                                    <input
                                        type="checkbox"
                                        checked={Boolean(formData.fromSavings || formData.paymentMethod === 'savings')}
                                        onChange={e => {
                                            const checked = e.target.checked;
                                            setFormData(prev => ({
                                                ...prev,
                                                fromSavings: checked,
                                                paymentMethod: checked ? (prev.paymentMethod || 'savings') : (prev.paymentMethod === 'savings' ? '' : prev.paymentMethod),
                                                goalId: checked ? prev.goalId : '',
                                            }));
                                            if (checked && mode !== 'once') setMode('once');
                                        }}
                                    />
                                    <span>Descontar de ahorros <small>(no resta del disponible del mes)</small></span>
                                </label>
                            )}
                        </>
                    ) : (
                        <div className="split-pay-box" role="group" aria-label="Medios de pago divididos">
                            <div className="split-pay-head">
                                <span className="split-pay-title">
                                    <Split size={14} aria-hidden="true" />
                                    Pagos divididos
                                </span>
                                <button
                                    type="button"
                                    className="split-pay-link"
                                    onClick={() => setPayments(list => [...list, makeSplitRow('other', '')])}
                                >
                                    <Plus size={14} aria-hidden="true" /> Agregar medio
                                </button>
                            </div>
                            {payments.map((row, idx) => (
                                <div key={row.id} className="split-pay-row">
                                    <div className="split-pay-fields">
                                        <select
                                            className="planner-input text-sm"
                                            aria-label={`Medio de pago ${idx + 1}`}
                                            value={row.method}
                                            onChange={e => updateSplitRow(row.id, { method: e.target.value })}
                                        >
                                            {PAYMENT_METHODS.map(method => (
                                                <option key={method.id} value={method.id}>{method.label}</option>
                                            ))}
                                        </select>
                                        <input
                                            type="number"
                                            inputMode="decimal"
                                            min="0.01"
                                            step="0.01"
                                            required
                                            className="planner-input text-sm"
                                            aria-label={`Monto del medio ${idx + 1}`}
                                            placeholder="Monto"
                                            value={row.amount}
                                            onChange={e => updateSplitRow(row.id, { amount: e.target.value })}
                                        />
                                        {payments.length > 2 && (
                                            <button
                                                type="button"
                                                className="split-pay-remove"
                                                aria-label={`Quitar medio ${idx + 1}`}
                                                onClick={() => setPayments(list => list.filter(p => p.id !== row.id))}
                                            >
                                                <X size={15} aria-hidden="true" />
                                            </button>
                                        )}
                                    </div>
                                    <div className="split-pay-sub">
                                        {row.method === 'credit' && cards.length > 0 && (
                                            <select
                                                className="planner-input text-xs"
                                                aria-label={`Tarjeta del medio ${idx + 1}`}
                                                value={row.card || ''}
                                                onChange={e => updateSplitRow(row.id, { card: e.target.value })}
                                            >
                                                <option value="">Sin tarjeta específica</option>
                                                {cards.map(card => <option key={card} value={card}>{card}</option>)}
                                            </select>
                                        )}
                                        {splitDiffCents > 0 && (
                                            <button
                                                type="button"
                                                className="split-pay-fill"
                                                onClick={() => fillRemainingInRow(row.id)}
                                            >
                                                Usar resto ({formatCurrency(splitDiffCents / 100)})
                                            </button>
                                        )}
                                    </div>
                                </div>
                            ))}
                            <p role="status" className={`split-pay-status ${totalCents > 0 && splitDiffCents === 0 ? 'ok' : 'warn'}`}>
                                {totalCents <= 0
                                    ? 'Ingresá primero el monto total del gasto.'
                                    : splitDiffCents === 0
                                        ? `Total asignado correctamente (${formatCurrency(splitSumCents / 100)})`
                                        : splitDiffCents > 0
                                            ? `Restan ${formatCurrency(splitDiffCents / 100)} por asignar`
                                            : `Excede el total en ${formatCurrency(Math.abs(splitDiffCents) / 100)}`}
                            </p>
                        </div>
                    )}

                    {formData.type !== 'savings' && mode === 'once' && (
                        <button type="button" className="split-pay-toggle" onClick={toggleSplitMode}>
                            <Split size={14} aria-hidden="true" />
                            {useSplit ? 'Usar un solo medio de pago' : 'Dividir en más de un medio de pago'}
                        </button>
                    )}

                    {showGoalPicker && (
                        <label className="block">
                            {formData.type === 'savings' ? 'Meta del mes' : 'Meta de ahorro a descontar (opcional)'}
                            <select className="planner-input w-full" aria-label="Meta de ahorro" value={formData.goalId || ''} onChange={e => setFormData({ ...formData, goalId: e.target.value })}>
                                <option value="">Sin meta</option>
                                {data.goals.map(goal => <option key={goal.id} value={goal.id}>{goal.name}</option>)}
                            </select>
                        </label>
                    )}
                    {!editing && !bill && !useSplit && <label className="block">Frecuencia
                        <select className="planner-input w-full" value={mode} onChange={e => {
                            setMode(e.target.value);
                            if (e.target.value !== 'once') setFormData({ ...formData, goalId: '', fromSavings: false });
                        }}>
                            <option value="once">Una vez</option>
                            <option value="monthly">Repetir cada mes</option>
                            <option value="installments" disabled={!formData.card}>Dividir en cuotas con tarjeta</option>
                        </select>
                    </label>}
                    {mode !== 'once' && !useSplit && <>
                        <label className="block">Cantidad de meses, incluido el actual
                            <input className="planner-input w-full" type="number" required min="2" max="60" value={count} onChange={e => setCount(e.target.value)} />
                        </label>
                        <p>{mode === 'monthly' ? 'Ingresá el monto mensual.' : 'Ingresá el total de la compra, incluidos los intereses.'} El primer pago se descuenta ahora y los demás quedan pendientes en el calendario. Cada pago se edita y elimina por separado.</p>
                    </>}
                    {editing && <button type="button" className="underline" onClick={reset}>Cancelar edición</button>}
                </div>
                <button disabled={(mode === 'installments' && !formData.card) || !splitValid}
                    type="submit"
                    className="w-full min-h-[48px] px-6 py-3.5 bg-indigo-600 dark:bg-indigo-500 text-white font-bold font-sans text-base rounded-xl shadow-md hover:bg-indigo-700 dark:hover:bg-indigo-600 active:scale-[0.99] transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                >
                    {editing ? 'Guardar cambios' : bill ? 'Confirmar y registrar pago' : 'Guardar gasto'}
                </button>
                {feedback && (
                    <p role="status" className="expense-saved-banner">
                        <CheckCircle2 size={15} aria-hidden="true" />
                        <span>{feedback}</span>
                    </p>
                )}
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
                                            {savingsPortion(expense) > 0 && (
                                                <span className="expense-savings-badge">
                                                    {savingsPortion(expense) >= expense.amount ? 'De ahorros' : `Parte de ahorros (${formatCurrency(savingsPortion(expense))})`}
                                                </span>
                                            )}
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
                                            const hasSplit = Array.isArray(expense.payments) && expense.payments.length >= 2;
                                            setUseSplit(hasSplit);
                                            setPayments(hasSplit
                                                ? expense.payments.map(p => makeSplitRow(p.method, String(p.amount), p.card || ''))
                                                : [makeSplitRow('cash', ''), makeSplitRow('transfer', '')]
                                            );
                                            setFormData({
                                                ...initial,
                                                ...expense,
                                                fromSavings: Boolean(expense.fromSavings),
                                                paymentMethod: expense.paymentMethod || (expense.card ? 'credit' : ''),
                                            });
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
