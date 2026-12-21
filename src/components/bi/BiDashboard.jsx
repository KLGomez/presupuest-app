import {
    Activity,
    AlertTriangle,
    CalendarClock,
    CheckCircle2,
    CreditCard,
    Flame,
    Info,
    Sparkles,
    TrendingDown,
    TrendingUp,
    Users,
    Wallet,
} from 'lucide-react'
import { formatMonthShort } from '../../utils/analytics'
import { formatCurrency as money } from '../../utils/formatters'
import WhatIfSimulator from './WhatIfSimulator'
import AiDiagnosisCard from './AiDiagnosisCard'

const formatPct = value => (
    value === null || !Number.isFinite(value)
        ? '–'
        : `${value > 0 ? '+' : ''}${(value * 100).toFixed(1).replace('.', ',')}%`
)

const formatShare = value => (
    Number.isFinite(value) ? `${Math.round(value * 100)}%` : '0%'
)

const INSIGHT_META = {
    alert: { icon: AlertTriangle, className: 'bi-insight-alert' },
    warning: { icon: Flame, className: 'bi-insight-warning' },
    info: { icon: Info, className: 'bi-insight-info' },
    positive: { icon: CheckCircle2, className: 'bi-insight-positive' },
}

export default function BiDashboard({ snapshot, categories = [], userId = null, onSelectMonth }) {
    const { current, pace, health, futureCommitments, habits, insights } = snapshot
    const hasAnyData = current.hasData || futureCommitments.totalNext6Months > 0

    if (!hasAnyData) {
        return (
            <section className="panel bi-empty">
                <span className="bi-empty-icon" aria-hidden="true">
                    <Sparkles size={24} />
                </span>
                <h3>Tu tablero BI se activa con tus primeros datos</h3>
                <p>
                    Cargá ingresos, presupuestos, gastos o cuotas del mes para ver tu puntuación de salud financiera, alertas automáticas, hábitos por medio de pago y proyección a 6 meses.
                </p>
            </section>
        )
    }

    const scoreValue = health.score ?? 0
    const scoreColor = health.score === null
        ? 'var(--line)'
        : scoreValue >= 80
            ? '#137e70'
            : scoreValue >= 60
                ? '#28bb91'
                : scoreValue >= 40
                    ? '#d97706'
                    : '#dc2626'

    const futurePeak = Math.max(1, ...futureCommitments.months.map(m => m.total))
    const weekdayPeak = Math.max(1, ...habits.byWeekday.map(d => d.amount))

    return (
        <div className="bi-stack tabular-nums">
            {/* Hero: Score de Salud Financiera + Alertas BI */}
            <div className="bi-hero-grid">
                <section className="panel bi-card" aria-labelledby="bi-score-title">
                    <div className="panel-head">
                        <div className="flex items-center gap-2 min-w-0">
                            <Activity size={18} className="bi-icon-accent shrink-0" aria-hidden="true" />
                            <h3 id="bi-score-title" className="bi-title">Salud financiera</h3>
                        </div>
                        <span className="bi-grade-badge">{health.grade}</span>
                    </div>

                    <div className="bi-score-layout">
                        <div
                            className="bi-score-ring"
                            style={{
                                background: health.score === null
                                    ? 'var(--line)'
                                    : `conic-gradient(${scoreColor} ${scoreValue}%, var(--line) 0)`,
                            }}
                            aria-label={health.score === null ? 'Sin datos suficientes' : `Puntaje de salud financiera: ${scoreValue} de 100`}
                        >
                            <div>
                                <strong>{health.score === null ? '–' : scoreValue}</strong>
                                <span>/ 100</span>
                            </div>
                        </div>

                        <div className="bi-pillars">
                            {health.pillars.length === 0 ? (
                                <p className="bi-subtitle">Cargá ingresos o gastos en este mes para calcular los 4 pilares.</p>
                            ) : (
                                health.pillars.map(p => (
                                    <div key={p.id} className="bi-pillar">
                                        <div className="bi-pillar-head">
                                            <span>{p.label}</span>
                                            <strong>{p.score}/{p.max}</strong>
                                        </div>
                                        <div className="bi-track">
                                            <span style={{ width: `${Math.round((p.score / p.max) * 100)}%` }} />
                                        </div>
                                        <small>{p.detail}</small>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>
                </section>

                <section className="panel bi-card" aria-labelledby="bi-insights-title">
                    <div className="panel-head">
                        <div className="flex items-center gap-2 min-w-0">
                            <Sparkles size={18} className="bi-icon-accent shrink-0" aria-hidden="true" />
                            <h3 id="bi-insights-title" className="bi-title">Hallazgos y alertas</h3>
                        </div>
                    </div>

                    {insights.length === 0 ? (
                        <p className="bi-subtitle">
                            Todo en orden por ahora. Cuando detectemos desvíos, picos de cuotas o logros de ahorro aparecerán acá automáticamente.
                        </p>
                    ) : (
                        <ul className="bi-insight-list">
                            {insights.map(item => {
                                const meta = INSIGHT_META[item.severity] || INSIGHT_META.info
                                const Icon = meta.icon
                                return (
                                    <li key={item.id} className={`bi-insight ${meta.className}`}>
                                        <span className="bi-insight-icon" aria-hidden="true">
                                            <Icon size={16} />
                                        </span>
                                        <div className="min-w-0">
                                            <strong>{item.title}</strong>
                                            <p>{item.detail}</p>
                                        </div>
                                    </li>
                                )
                            })}
                        </ul>
                    )}
                </section>
            </div>

            {/* KPIs de ritmo y comparación */}
            <section className="bi-kpi-grid" aria-label="Indicadores de ritmo mensual">
                <article className="panel bi-kpi-card">
                    <span className="bi-kpi-label">Gasto vs. mes anterior</span>
                    <strong className="bi-kpi-value">{formatPct(pace.momSpendingPct)}</strong>
                    <small className="bi-kpi-meta">
                        {pace.momSpendingDelta === null
                            ? `Sin datos de ${formatMonthShort(pace.prevMonthKey)}`
                            : `${pace.momSpendingDelta > 0 ? '+' : ''}${money(pace.momSpendingDelta)} vs. ${formatMonthShort(pace.prevMonthKey)}`}
                    </small>
                </article>
                <article className="panel bi-kpi-card">
                    <span className="bi-kpi-label">Vs. promedio ({pace.historyMonthsCount || 0} {pace.historyMonthsCount === 1 ? 'mes' : 'meses'})</span>
                    <strong className="bi-kpi-value">{formatPct(pace.vsAvg3mPct)}</strong>
                    <small className="bi-kpi-meta">
                        {pace.avg3mSpending === null
                            ? 'Necesitás al menos 1 mes previo'
                            : `Promedio habitual ${money(pace.avg3mSpending)}`}
                    </small>
                </article>
                <article className="panel bi-kpi-card">
                    <span className="bi-kpi-label">Ritmo diario variable</span>
                    <strong className="bi-kpi-value">{money(pace.dailyVariableAvg)}</strong>
                    <small className="bi-kpi-meta">
                        En {pace.daysElapsed} de {pace.daysInMonth} días (sin cuotas ni ahorro)
                    </small>
                </article>
                <article className="panel bi-kpi-card">
                    <span className="bi-kpi-label">Cierre estimado</span>
                    <strong className={`bi-kpi-value ${current.closing < 0 ? 'bi-text-risk' : ''}`}>
                        {money(current.closing)}
                    </strong>
                    <small className="bi-kpi-meta flex items-center gap-1">
                        {current.closing >= 0
                            ? <><TrendingUp size={13} aria-hidden="true" /> Proyectado favorable</>
                            : <><TrendingDown size={13} aria-hidden="true" /> Revisar gastos restantes</>}
                    </small>
                </article>
            </section>

            {/* Compromisos futuros 6 meses */}
            <section className="panel bi-card" aria-labelledby="bi-future-title">
                <div className="panel-head flex-wrap gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                        <CalendarClock size={18} className="bi-icon-accent shrink-0" aria-hidden="true" />
                        <h3 id="bi-future-title" className="bi-title">Compromisos futuros (próximos 6 meses)</h3>
                    </div>
                    <span className="bi-total-pill">Total {money(futureCommitments.totalNext6Months)}</span>
                </div>

                <div className="bi-legend">
                    <span><i className="bi-dot-installment" />Cuotas / series</span>
                    <span><i className="bi-dot-other" />Otros vencimientos</span>
                    {futureCommitments.peakMonth && (
                        <span className="bi-peak-note">
                            Pico: {formatMonthShort(futureCommitments.peakMonth.key)} ({money(futureCommitments.peakMonth.total)})
                        </span>
                    )}
                </div>

                <div className="bi-bars">
                    {futureCommitments.months.map(m => {
                        const instH = m.installmentsTotal ? Math.max(4, (m.installmentsTotal / futurePeak) * 100) : 0
                        const otherH = m.otherTotal ? Math.max(4, (m.otherTotal / futurePeak) * 100) : 0
                        const isPeak = futureCommitments.peakMonth?.key === m.key
                        const label = `${formatMonthShort(m.key)}: ${money(m.total)} (${m.count} pendientes)`
                        return (
                            <button
                                key={m.key}
                                type="button"
                                className={`bi-bar-col ${isPeak ? 'is-peak' : ''}`}
                                onClick={() => onSelectMonth(m.key)}
                                title={label}
                                aria-label={label}
                            >
                                <span className="bi-bar-amount">{m.total > 0 ? money(m.total) : '–'}</span>
                                <span className="bi-bar-track">
                                    {m.total > 0 && (
                                        <span className="bi-bar-stack">
                                            {otherH > 0 && <span className="bi-bar-seg bi-seg-other" style={{ height: `${otherH}%` }} />}
                                            {instH > 0 && <span className="bi-bar-seg bi-seg-inst" style={{ height: `${instH}%` }} />}
                                        </span>
                                    )}
                                </span>
                                <span className="bi-bar-label">{formatMonthShort(m.key)}</span>
                            </button>
                        )
                    })}
                </div>

                {futureCommitments.endingSoon.length > 0 && (
                    <div className="bi-ending-box">
                        <h4>Cuotas que terminan pronto</h4>
                        <ul>
                            {futureCommitments.endingSoon.slice(0, 5).map((item, idx) => (
                                <li key={`${item.service}-${item.finalMonth}-${idx}`}>
                                    <span>
                                        <strong>{item.service}</strong>
                                        {item.card ? ` · ${item.card}` : ''} ({item.sequence})
                                    </span>
                                    <span className="bi-ending-meta">
                                        {formatMonthShort(item.finalMonth)} · {money(item.amount)}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
            </section>

            {/* Hábitos de consumo */}
            <div className="bi-habits-grid">
                <section className="panel bi-card" aria-labelledby="bi-payment-title">
                    <div className="panel-head">
                        <div className="flex items-center gap-2 min-w-0">
                            <CreditCard size={18} className="bi-icon-accent shrink-0" aria-hidden="true" />
                            <h3 id="bi-payment-title" className="bi-title">Por medio de pago</h3>
                        </div>
                    </div>
                    {habits.byPaymentMethod.length === 0 ? (
                        <p className="bi-subtitle">Sin gastos registrados este mes.</p>
                    ) : (
                        <ul className="bi-rank-list">
                            {habits.byPaymentMethod.map(item => (
                                <li key={item.label}>
                                    <div className="bi-rank-head">
                                        <span><strong>{item.label}</strong> <small>({item.count})</small></span>
                                        <span>{money(item.amount)} · {formatShare(item.share)}</span>
                                    </div>
                                    <div className="bi-track">
                                        <span style={{ width: `${Math.max(2, Math.round(item.share * 100))}%` }} />
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>

                <section className="panel bi-card" aria-labelledby="bi-weekday-title">
                    <div className="panel-head flex-wrap gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                            <Wallet size={18} className="bi-icon-accent shrink-0" aria-hidden="true" />
                            <h3 id="bi-weekday-title" className="bi-title">Por día de la semana</h3>
                        </div>
                        {habits.peakDay && (
                            <span className="bi-subtitle-pill">Pico: {habits.peakDay.label}</span>
                        )}
                    </div>
                    <div className="bi-weekdays">
                        {habits.byWeekday.map(day => {
                            const h = day.amount ? Math.max(6, (day.amount / weekdayPeak) * 100) : 0
                            const isPeak = habits.peakDay?.id === day.id
                            return (
                                <div
                                    key={day.id}
                                    className={`bi-weekday-col ${isPeak ? 'is-peak' : ''}`}
                                    title={`${day.label}: ${money(day.amount)} (${day.count} mov.)`}
                                >
                                    <span className="bi-weekday-track">
                                        {h > 0 && <span className="bi-weekday-bar" style={{ height: `${h}%` }} />}
                                    </span>
                                    <span className="bi-weekday-label">{day.short}</span>
                                </div>
                            )
                        })}
                    </div>
                    <div className="bi-small-box">
                        <div>
                            <strong>Gastos hormiga</strong>
                            <p>Consumos menores o iguales a {money(habits.smallExpenses.threshold)} (sin cuotas ni venc.).</p>
                        </div>
                        <div className="text-right shrink-0">
                            <strong>{money(habits.smallExpenses.total)}</strong>
                            <small className="block">{habits.smallExpenses.count} mov. · {formatShare(habits.smallExpenses.share)}</small>
                        </div>
                    </div>
                </section>

                <section className="panel bi-card" aria-labelledby="bi-concepts-title">
                    <div className="panel-head">
                        <h3 id="bi-concepts-title" className="bi-title">Principales conceptos</h3>
                    </div>
                    {habits.topConcepts.length === 0 ? (
                        <p className="bi-subtitle">Sin gastos registrados este mes.</p>
                    ) : (
                        <ul className="bi-concepts-list">
                            {habits.topConcepts.map(item => (
                                <li key={item.label}>
                                    <div className="min-w-0">
                                        <strong>{item.label}</strong>
                                        <small>{item.count} {item.count === 1 ? 'vez' : 'veces'} · ticket prom. {money(item.avgTicket)}</small>
                                    </div>
                                    <span className="bi-concept-amount">{money(item.amount)}</span>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>

                {habits.byAuthor.length > 0 && (
                    <section className="panel bi-card" aria-labelledby="bi-author-title">
                        <div className="panel-head">
                            <div className="flex items-center gap-2 min-w-0">
                                <Users size={18} className="bi-icon-accent shrink-0" aria-hidden="true" />
                                <h3 id="bi-author-title" className="bi-title">Por integrante</h3>
                            </div>
                        </div>
                        <ul className="bi-rank-list">
                            {habits.byAuthor.map(item => (
                                <li key={item.name}>
                                    <div className="bi-rank-head">
                                        <span><strong>{item.name}</strong> <small>({item.count})</small></span>
                                        <span>{money(item.amount)} · {formatShare(item.share)}</span>
                                    </div>
                                    <div className="bi-track">
                                        <span style={{ width: `${Math.max(2, Math.round(item.share * 100))}%` }} />
                                    </div>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}
            </div>

            {/* Diagnóstico ejecutivo con IA */}
            <AiDiagnosisCard snapshot={snapshot} categories={categories} userId={userId} />

            {/* Simulador */}
            <WhatIfSimulator snapshot={snapshot} />
        </div>
    )
}
