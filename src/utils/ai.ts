import type { Category, ExpenseTypeId, PaymentMethodId, StorageAdapter } from '../types/planner.ts'
import type {
    AiDiagnosisPayload,
    AiDiagnosisResult,
    AiQuota,
    BiSnapshot,
    CachedDiagnosis,
    ParsedExpenseRaw,
    ParsedExpenseResult,
} from '../types/analytics.ts'

const DIAGNOSIS_CACHE_PREFIX = 'presupuestapp_ai_diag:'
const ALLOWED_TYPES = new Set<string>(['need', 'want', 'savings', 'debt'])
const ALLOWED_METHODS = new Set<string>(['', 'cash', 'transfer', 'qr', 'debit', 'credit', 'auto_debit', 'savings', 'other'])
const ALLOWED_MODES = new Set<string>(['once', 'monthly', 'installments'])

function isExpenseType(value: unknown): value is ExpenseTypeId {
    return typeof value === 'string' && ALLOWED_TYPES.has(value)
}

function isPaymentMethodOrEmpty(value: unknown): value is PaymentMethodId | '' {
    return typeof value === 'string' && ALLOWED_METHODS.has(value)
}

function isExpenseMode(value: unknown): value is ParsedExpenseResult['mode'] {
    return typeof value === 'string' && ALLOWED_MODES.has(value)
}

export interface ApplyParsedExpenseContext {
    categories?: ReadonlyArray<Pick<Category, 'id'>>
    cards?: ReadonlyArray<string>
    selectedMonth?: string
    fallbackDate: string
}

export interface AiAssistantResponse {
    data?: unknown
    quota?: AiQuota | null
    error?: string
    [key: string]: unknown
}

export function buildBiDiagnosisPayload(
    snapshot: BiSnapshot | null | undefined,
    categories: ReadonlyArray<Category> = [],
): AiDiagnosisPayload | null {
    if (!snapshot) return null
    return {
        month: snapshot.selectedMonth,
        current: snapshot.current,
        pace: snapshot.pace,
        health: snapshot.health,
        futureCommitments: {
            totalNext6Months: snapshot.futureCommitments?.totalNext6Months || 0,
            peakMonth: snapshot.futureCommitments?.peakMonth || null,
            endingSoon: (snapshot.futureCommitments?.endingSoon || []).slice(0, 5),
            months: (snapshot.futureCommitments?.months || []).map(m => ({
                key: m.key,
                total: m.total,
                installmentsTotal: m.installmentsTotal,
                otherTotal: m.otherTotal,
            })),
        },
        habits: {
            byPaymentMethod: (snapshot.habits?.byPaymentMethod || []).slice(0, 6),
            peakDay: snapshot.habits?.peakDay || null,
            topConcepts: (snapshot.habits?.topConcepts || []).slice(0, 6),
            smallExpenses: snapshot.habits?.smallExpenses || null,
            byAuthor: (snapshot.habits?.byAuthor || []).slice(0, 6),
        },
        insights: (snapshot.insights || []).map(i => ({
            severity: i.severity,
            title: i.title,
            detail: i.detail,
        })),
        categoriesCount: categories.length,
    }
}

export function hashDiagnosisPayload(payload: unknown): string {
    const raw = JSON.stringify(payload || {})
    let hash = 2166136261
    for (let i = 0; i < raw.length; i += 1) {
        hash ^= raw.charCodeAt(i)
        hash = Math.imul(hash, 16777619)
    }
    return (hash >>> 0).toString(36)
}

export function loadCachedDiagnosis(
    storage: Pick<StorageAdapter, 'getItem'> | null | undefined,
    monthKey: string | null | undefined,
    fingerprint: string | null | undefined,
): CachedDiagnosis | null {
    if (!storage || !monthKey || !fingerprint) return null
    try {
        const raw = storage.getItem(DIAGNOSIS_CACHE_PREFIX + monthKey)
        if (!raw) return null
        const parsed = JSON.parse(raw) as Partial<CachedDiagnosis> | null
        if (parsed?.fingerprint !== fingerprint || !parsed?.data?.summary) return null
        return parsed as CachedDiagnosis
    } catch {
        return null
    }
}

export function saveCachedDiagnosis(
    storage: Pick<StorageAdapter, 'setItem'> | null | undefined,
    monthKey: string | null | undefined,
    fingerprint: string | null | undefined,
    data: AiDiagnosisResult | null | undefined,
    quota: AiQuota | null = null,
): void {
    if (!storage || !monthKey || !fingerprint || !data) return
    try {
        storage.setItem(
            DIAGNOSIS_CACHE_PREFIX + monthKey,
            JSON.stringify({ fingerprint, data, quota, savedAt: new Date().toISOString() }),
        )
    } catch { /* Almacenamiento opcional */ }
}

export function applyParsedExpense(
    parsed: ParsedExpenseRaw | null | undefined,
    { categories = [], cards = [], selectedMonth, fallbackDate }: ApplyParsedExpenseContext,
): ParsedExpenseResult {
    const notes: string[] = []
    if (parsed?.notes) notes.push(String(parsed.notes).trim())

    const validCatIds = new Set(categories.map(c => c.id))
    const categoryId = parsed?.categoryId && validCatIds.has(parsed.categoryId)
        ? parsed.categoryId
        : (validCatIds.has('other') ? 'other' : (categories[0]?.id || 'other'))

    const cardMap = new Map(cards.map(c => [String(c).toLowerCase(), c]))
    let card = parsed?.card ? (cardMap.get(String(parsed.card).toLowerCase()) || '') : ''
    let paymentMethod: PaymentMethodId | '' = isPaymentMethodOrEmpty(parsed?.paymentMethod) ? parsed.paymentMethod : ''
    if (card && paymentMethod !== 'credit') paymentMethod = 'credit'
    if (paymentMethod !== 'credit') card = ''

    const type: ExpenseTypeId = isExpenseType(parsed?.type) ? parsed.type : 'need'
    const fromSavings = type !== 'savings' && (Boolean(parsed?.fromSavings) || paymentMethod === 'savings')
    let mode: ParsedExpenseResult['mode'] = isExpenseMode(parsed?.mode) ? parsed.mode : 'once'
    let count = '2'
    if (mode === 'installments') {
        if (!card) {
            mode = 'once'
            notes.push('Elegí una tarjeta de crédito si querés dividir este gasto en cuotas.')
        } else {
            const n = Math.round(Number(parsed?.installments) || 2)
            count = String(Math.min(60, Math.max(2, n)))
        }
    } else if (mode === 'monthly') {
        const n = Math.round(Number(parsed?.installments) || 2)
        count = String(Math.min(60, Math.max(2, n)))
    }

    let date = fallbackDate
    if (typeof parsed?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date)) {
        if (selectedMonth && parsed.date.startsWith(selectedMonth + '-')) {
            date = parsed.date
        } else {
            notes.push(`Fecha detectada (${parsed.date}) fuera del mes activo; se dejó ${fallbackDate}.`)
        }
    }

    const parsedAmount = Number(parsed?.amount)
    const amount = Number.isFinite(parsedAmount) && parsedAmount > 0
        ? String(Math.round(parsedAmount * 100) / 100)
        : ''

    return {
        formPatch: {
            description: String(parsed?.description || '').trim(),
            amount,
            date,
            categoryId,
            type,
            paymentMethod,
            card,
            fromSavings,
        },
        mode,
        count,
        confidence: parsed?.confidence || 'media',
        note: notes.filter(Boolean).join(' '),
    }
}

export async function requestAiAssistant<T extends Record<string, unknown> = AiAssistantResponse>(
    action: string,
    payload: Record<string, unknown> = {},
): Promise<T> {
    const { supabase } = await import('./supabase.ts')
    const { data } = await supabase.auth.getSession()
    const token = data?.session?.access_token
    if (!token) throw new Error('Iniciá sesión para usar el asistente de IA.')

    const response = await fetch('/api/ai_assistant', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action, ...payload }),
    })

    const result = await response.json().catch(() => ({})) as T & { error?: string }
    if (!response.ok) {
        throw new Error(result?.error || 'No se pudo completar la consulta de IA.')
    }
    return result
}
