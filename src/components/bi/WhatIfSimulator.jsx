import { useMemo, useState } from 'react'
import { Calculator } from 'lucide-react'
import { formatMonthShort, simulateWhatIf } from '../../utils/analytics'
import { formatCurrency as money } from '../../utils/formatters'

const INSTALLMENT_OPTIONS = [1, 3, 6, 12, 18, 24]

export default function WhatIfSimulator({ snapshot }) {
    const [amount, setAmount] = useState('')
    const [installments, setInstallments] = useState(6)
    const [savingsDelta, setSavingsDelta] = useState('')

    const result = useMemo(() => simulateWhatIf(snapshot, {
        amount: Number(amount) || 0,
        installments,
        monthlySavingsDelta: Number(savingsDelta) || 0,
    }), [snapshot, amount, installments, savingsDelta])

    const verdictClass = result.verdict === 'Viable'
        ? 'bi-verdict-ok'
        : result.verdict === 'Ajustado'
            ? 'bi-verdict-warn'
            : 'bi-verdict-risk'

    const hasSimulation = (Number(amount) || 0) > 0 || (Number(savingsDelta) || 0) !== 0

    return (
        <section className="panel bi-card" aria-labelledby="bi-sim-title">
            <div className="panel-head flex-wrap gap-2">
                <div className="flex items-center gap-2 min-w-0">
                    <Calculator size={18} className="bi-icon-accent shrink-0" aria-hidden="true" />
                    <h3 id="bi-sim-title" className="bi-title">Simulador «¿Qué pasa si…?»</h3>
                </div>
                <span className={`bi-verdict ${verdictClass}`} role="status">
                    {result.verdict}
                </span>
            </div>
            <p className="bi-subtitle">
                Simulá una compra en cuotas o un aumento de ahorro sin modificar tus datos. Usa tus ingresos actuales y el gasto promedio de hasta 3 meses como referencia.
            </p>

            <div className="bi-sim-controls">
                <label className="bi-field">
                    <span>Monto a evaluar (ARS)</span>
                    <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="100"
                        className="planner-input w-full"
                        aria-label="Monto de compra simulada"
                        placeholder="Ej. 180000"
                        value={amount}
                        onChange={e => setAmount(e.target.value)}
                    />
                </label>
                <label className="bi-field">
                    <span>Cuotas</span>
                    <select
                        className="planner-input w-full"
                        aria-label="Cantidad de cuotas simuladas"
                        value={installments}
                        onChange={e => setInstallments(Number(e.target.value))}
                    >
                        {INSTALLMENT_OPTIONS.map(opt => (
                            <option key={opt} value={opt}>
                                {opt === 1 ? '1 pago' : `${opt} cuotas`}
                            </option>
                        ))}
                    </select>
                </label>
                <label className="bi-field">
                    <span>Ahorro extra mensual (opcional)</span>
                    <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="100"
                        className="planner-input w-full"
                        aria-label="Ahorro mensual adicional simulado"
                        placeholder="0"
                        value={savingsDelta}
                        onChange={e => setSavingsDelta(e.target.value)}
                    />
                </label>
            </div>

            <div className="bi-sim-summary">
                <div>
                    <span className="bi-kpi-label">Cuota mensual</span>
                    <strong className="bi-kpi-value">{money(result.monthlyInstallment)}</strong>
                </div>
                <div>
                    <span className="bi-kpi-label">Saldo mínimo proyectado</span>
                    <strong className={`bi-kpi-value ${result.minBalance < 0 ? 'bi-text-risk' : ''}`}>
                        {money(result.minBalance)}
                    </strong>
                </div>
                <div>
                    <span className="bi-kpi-label">Meses en negativo</span>
                    <strong className={`bi-kpi-value ${result.negativeMonths > 0 ? 'bi-text-risk' : ''}`}>
                        {result.negativeMonths} / 6
                    </strong>
                </div>
            </div>

            <div className="bi-sim-grid" role="region" aria-label="Proyección mensual simulada">
                <div className="overflow-x-auto">
                    <table className="bi-table">
                        <thead>
                            <tr>
                                <th className="text-left">Mes</th>
                                <th>Base</th>
                                <th>Impacto</th>
                                <th>Después</th>
                            </tr>
                        </thead>
                        <tbody>
                            {result.months.map(m => (
                                <tr key={m.key}>
                                    <th className="text-left">{formatMonthShort(m.key)}</th>
                                    <td>{money(m.baseBalance)}</td>
                                    <td className={m.extraCost > 0 ? 'bi-text-muted' : ''}>
                                        {m.extraCost > 0 ? `-${money(m.extraCost)}` : '–'}
                                    </td>
                                    <td className={m.newBalance < 0 ? 'bi-text-risk font-bold' : 'font-bold'}>
                                        {money(m.newBalance)}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>
            {!hasSimulation && (
                <p className="bi-hint">Ingresá un monto para ver al instante el impacto en los próximos 6 meses.</p>
            )}
        </section>
    )
}
