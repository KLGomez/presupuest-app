const DIAGNOSIS_CACHE_PREFIX = 'presupuestapp_ai_diag:'
const ALLOWED_TYPES = new Set(['need', 'want', 'savings', 'debt'])
const ALLOWED_METHODS = new Set(['', 'cash', 'transfer', 'qr', 'debit', 'credit', 'auto_debit', 'other'])
const ALLOWED_MODES = new Set(['once', 'monthly', 'installments'])

export function buildBiDiagnosisPayload(snapshot, categories = []) {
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

export function hashDiagnosisPayload(payload) {
    const raw = JSON.stringify(payload || {})
    let hash = 2166136261
    for (let i = 0; i < raw.length; i += 1) {
        hash ^= raw.charCodeAt(i)
        hash = Math.imul(hash, 16777619)
    }
    return (hash >>> 0).toString(36)
}

export function loadCachedDiagnosis(storage, monthKey, fingerprint) {
    if (!storage || !monthKey || !fingerprint) return null
    try {
        const raw = storage.getItem(DIAGNOSIS_CACHE_PREFIX + monthKey)
        if (!raw) return null
        const parsed = JSON.parse(raw)
        if (parsed?.fingerprint !== fingerprint || !parsed?.data?.summary) return null
        return parsed
    } catch {
        return null
    }
}

export function saveCachedDiagnosis(storage, monthKey, fingerprint, data, quota = null) {
    if (!storage || !monthKey || !fingerprint || !data) return
    try {
        storage.setItem(
            DIAGNOSIS_CACHE_PREFIX + monthKey,
            JSON.stringify({ fingerprint, data, quota, savedAt: new Date().toISOString() }),
        )
    } catch { /* Almacenamiento opcional */ }
}

export function applyParsedExpense(parsed, { categories = [], cards = [], selectedMonth, fallbackDate }) {
    const notes = []
    if (parsed?.notes) notes.push(String(parsed.notes).trim())

    const validCatIds = new Set(categories.map(c => c.id))
    let categoryId = parsed?.categoryId && validCatIds.has(parsed.categoryId)
        ? parsed.categoryId
        : (validCatIds.has('other') ? 'other' : (categories[0]?.id || 'other'))

    const cardMap = new Map(cards.map(c => [String(c).toLowerCase(), c]))
    let card = parsed?.card ? (cardMap.get(String(parsed.card).toLowerCase()) || '') : ''
    let paymentMethod = ALLOWED_METHODS.has(parsed?.paymentMethod) ? parsed.paymentMethod : ''
    if (card && paymentMethod !== 'credit') paymentMethod = 'credit'
    if (paymentMethod !== 'credit') card = ''

    const type = ALLOWED_TYPES.has(parsed?.type) ? parsed.type : 'need'
    let mode = ALLOWED_MODES.has(parsed?.mode) ? parsed.mode : 'once'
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

    const amount = Number.isFinite(Number(parsed?.amount)) && Number(parsed.amount) > 0
        ? String(Math.round(Number(parsed.amount) * 100) / 100)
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
        },
        mode,
        count,
        confidence: parsed?.confidence || 'media',
        note: notes.filter(Boolean).join(' '),
    }
}

export async function compressReceiptImage(file, { maxDim = 1280, quality = 0.82 } = {}) {
    if (!file || !String(file.type || '').startsWith('image/')) {
        throw new Error('Seleccioná un archivo de imagen válido (JPG, PNG o WebP).')
    }
    const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result || ''))
        reader.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'))
        reader.readAsDataURL(file)
    })

    const img = await new Promise((resolve, reject) => {
        const el = new Image()
        el.onload = () => resolve(el)
        el.onerror = () => reject(new Error('No se pudo procesar la imagen.'))
        el.src = dataUrl
    })

    const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1))
    const width = Math.max(1, Math.round((img.width || 1) * scale))
    const height = Math.max(1, Math.round((img.height || 1) * scale))

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('El navegador no pudo preparar la imagen.')
    ctx.drawImage(img, 0, 0, width, height)

    const jpegUrl = canvas.toDataURL('image/jpeg', quality)
    const commaIdx = jpegUrl.indexOf(',')
    if (commaIdx === -1) throw new Error('No se pudo codificar la imagen.')
    const imageBase64 = jpegUrl.slice(commaIdx + 1)
    return { mimeType: 'image/jpeg', imageBase64 }
}

export async function requestAiAssistant(action, payload = {}) {
    const { supabase } = await import('./supabase.js')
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

    const result = await response.json().catch(() => ({}))
    if (!response.ok) {
        throw new Error(result?.error || 'No se pudo completar la consulta de IA.')
    }
    return result
}
