import { useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, LoaderCircle, RefreshCw, Sparkles } from 'lucide-react'
import {
    buildBiDiagnosisPayload,
    hashDiagnosisPayload,
    loadCachedDiagnosis,
    requestAiAssistant,
    saveCachedDiagnosis,
} from '../../utils/ai'

const IMPACT_CLASS = {
    alto: 'ai-impact-high',
    medio: 'ai-impact-mid',
    bajo: 'ai-impact-low',
}

export default function AiDiagnosisCard({ snapshot, categories = [], userId = null }) {
    const payload = useMemo(() => buildBiDiagnosisPayload(snapshot, categories), [snapshot, categories])
    const fingerprint = useMemo(() => hashDiagnosisPayload(payload), [payload])
    const monthKey = snapshot?.selectedMonth || ''

    const cached = useMemo(() => (
        typeof window !== 'undefined' && monthKey
            ? loadCachedDiagnosis(localStorage, monthKey, fingerprint)
            : null
    ), [monthKey, fingerprint])

    const [freshResult, setFreshResult] = useState(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')

    const active = freshResult?.fingerprint === fingerprint ? freshResult : cached
    const diagnosis = active?.data || null
    const quota = active?.quota || null

    async function runDiagnosis() {
        if (!userId || !payload) return
        setBusy(true)
        setError('')
        try {
            const res = await requestAiAssistant('diagnose', { snapshot: payload })
            if (!res?.data?.summary) {
                throw new Error('La respuesta de IA no tuvo el formato esperado.')
            }
            const next = { fingerprint, data: res.data, quota: res.quota || null, savedAt: new Date().toISOString() }
            setFreshResult(next)
            saveCachedDiagnosis(localStorage, monthKey, fingerprint, res.data, res.quota || null)
        } catch (err) {
            setError(err?.message && err.message.length < 180 ? err.message : 'No se pudo generar el diagnóstico con IA.')
        } finally {
            setBusy(false)
        }
    }

    return (
        <section className="panel bi-card ai-diag-card" aria-labelledby="ai-diag-title">
            <div className="panel-head flex-wrap gap-2">
                <div className="flex items-center gap-2 min-w-0">
                    <span className="ai-badge-icon" aria-hidden="true">
                        <Sparkles size={16} />
                    </span>
                    <div className="min-w-0">
                        <h3 id="ai-diag-title" className="bi-title">Diagnóstico ejecutivo con IA</h3>
                        <p className="ai-card-sub">LangChain + Gemini sobre tus métricas BI exactas</p>
                    </div>
                </div>
                {userId && (
                    <button
                        type="button"
                        className="ai-primary-btn"
                        disabled={busy || !snapshot?.current?.hasData}
                        onClick={runDiagnosis}
                    >
                        {busy ? (
                            <>
                                <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                                <span>Analizando…</span>
                            </>
                        ) : diagnosis ? (
                            <>
                                <RefreshCw size={14} aria-hidden="true" />
                                <span>Actualizar análisis</span>
                            </>
                        ) : (
                            <>
                                <Sparkles size={15} aria-hidden="true" />
                                <span>Analizar mi mes con IA</span>
                            </>
                        )}
                    </button>
                )}
            </div>

            {!userId ? (
                <p className="bi-subtitle">
                    Iniciá sesión en tu cuenta para generar recomendaciones personalizadas con IA. El resto del tablero BI sigue funcionando 100% offline.
                </p>
            ) : !diagnosis && !error ? (
                <p className="bi-subtitle">
                    Obtené un resumen claro en español con tus logros, riesgos del mes y hasta 4 acciones concretas. Se guarda en este dispositivo para no repetir consultas si no cambian tus datos.
                </p>
            ) : null}

            {error && <p role="alert" className="ai-error">{error}</p>}

            {diagnosis && (
                <div className="ai-diag-body">
                    <p className="ai-summary">{diagnosis.summary}</p>

                    <div className="ai-diag-cols">
                        {!!diagnosis.highlights?.length && (
                            <div className="ai-diag-box">
                                <h4><CheckCircle2 size={14} aria-hidden="true" /> Puntos fuertes</h4>
                                <ul>
                                    {diagnosis.highlights.map((item, idx) => (
                                        <li key={idx}>{item}</li>
                                    ))}
                                </ul>
                            </div>
                        )}
                        {!!diagnosis.risks?.length && (
                            <div className="ai-diag-box ai-diag-risks">
                                <h4><AlertTriangle size={14} aria-hidden="true" /> A vigilar</h4>
                                <ul>
                                    {diagnosis.risks.map((item, idx) => (
                                        <li key={idx}>{item}</li>
                                    ))}
                                </ul>
                            </div>
                        )}
                    </div>

                    {!!diagnosis.actions?.length && (
                        <div className="ai-actions-wrap">
                            <h4>Plan de acción sugerido</h4>
                            <ul className="ai-actions-list">
                                {diagnosis.actions.map((act, idx) => (
                                    <li key={idx}>
                                        <div className="ai-action-head">
                                            <strong>{act.title}</strong>
                                            <span className={`ai-impact ${IMPACT_CLASS[act.impact] || 'ai-impact-mid'}`}>
                                                Impacto {act.impact}
                                            </span>
                                        </div>
                                        <p>{act.detail}</p>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}

                    {quota && (
                        <p className="ai-quota-note">
                            Consultas disponibles hoy: {quota.remaining} de {quota.limit}
                        </p>
                    )}
                </div>
            )}
        </section>
    )
}
