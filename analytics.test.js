import test from 'node:test'
import assert from 'node:assert/strict'
import { buildBiSnapshot, simulateWhatIf } from './src/utils/analytics.ts'
import {
    applyParsedExpense,
    buildBiDiagnosisPayload,
    hashDiagnosisPayload,
    loadCachedDiagnosis,
    saveCachedDiagnosis,
} from './src/utils/ai.ts'
import { CATEGORIES } from './src/utils/constants.ts'

function memoryDb(initial = {}) {
    const map = new Map(Object.entries(initial))
    return {
        get length() { return map.size },
        key: i => [...map.keys()][i] ?? null,
        getItem: k => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => map.set(k, String(v)),
        removeItem: k => map.delete(k),
    }
}

function monthJson(monthKey, overrides = {}) {
    return JSON.stringify({
        monthKey,
        income: 0,
        otherIncomes: [],
        budgets: {},
        goals: [],
        expenses: [],
        maturities: [],
        filterCategory: 'all',
        filterType: 'all',
        ...overrides,
    })
}

test('buildBiSnapshot soporta almacenamiento vacío sin errores', () => {
    const db = memoryDb()
    const snap = buildBiSnapshot(db, '2026-12', CATEGORIES, new Date(2026, 11, 15))
    assert.equal(snap.current.hasData, false)
    assert.equal(snap.health.score, null)
    assert.equal(snap.health.grade, 'Sin datos')
    assert.deepEqual(snap.health.pillars, [])
    assert.equal(snap.futureCommitments.totalNext6Months, 0)
    assert.equal(snap.futureCommitments.months.length, 6)
    assert.deepEqual(snap.insights, [])
})

test('buildBiSnapshot calcula score saludable vs crítico y tolera meses corruptos', () => {
    const healthyDb = memoryDb({
        'planner-2026-12': monthJson('2026-12', {
            income: 1000000,
            budgets: { food: 250000, utilities: 100000 },
            expenses: [
                { id: 'e1', date: '2026-12-05', description: 'Super', amount: 180000, categoryId: 'food', type: 'need' },
                { id: 'e2', date: '2026-12-06', description: 'Luz', amount: 60000, categoryId: 'utilities', type: 'need' },
                { id: 'e3', date: '2026-12-07', description: 'Plazo fijo', amount: 220000, categoryId: 'savings', type: 'savings' },
            ],
        }),
        'planner-2026-11': '{corrupt-json',
    })
    const healthy = buildBiSnapshot(healthyDb, '2026-12', CATEGORIES, new Date(2026, 11, 15))
    assert.equal(healthy.health.grade, 'Excelente')
    assert.ok(healthy.health.score >= 85)
    assert.equal(healthy.pace.momSpendingDelta, null)

    const criticalDb = memoryDb({
        'planner-2026-12': monthJson('2026-12', {
            income: 500000,
            budgets: { food: 100000, entertainment: 50000 },
            expenses: [
                { id: 'e1', date: '2026-12-02', description: 'Super', amount: 220000, categoryId: 'food', type: 'need' },
                { id: 'e2', date: '2026-12-03', description: 'Salida', amount: 180000, categoryId: 'entertainment', type: 'want' },
                { id: 'e3', date: '2026-12-04', description: 'Tarjeta', amount: 200000, categoryId: 'debt', type: 'debt' },
            ],
            maturities: [
                { id: 'm1', date: '2026-12-28', service: 'Alquiler', amount: 250000, status: 'pending', type: 'need' },
            ],
        }),
    })
    const critical = buildBiSnapshot(criticalDb, '2026-12', CATEGORIES, new Date(2026, 11, 15))
    assert.equal(critical.health.grade, 'Crítico')
    assert.ok(critical.health.score < 40)
    assert.ok(critical.insights.some(i => i.severity === 'alert'))
})

test('buildBiSnapshot analiza compromisos futuros, hábitos, gastos hormiga, autores y desvíos', () => {
    const db = memoryDb({
        'planner-2026-09': monthJson('2026-09', {
            income: 800000,
            expenses: [{ id: 'h1', date: '2026-09-10', description: 'Super', amount: 100000, categoryId: 'food', type: 'need' }],
        }),
        'planner-2026-10': monthJson('2026-10', {
            income: 800000,
            expenses: [{ id: 'h2', date: '2026-10-10', description: 'Super', amount: 100000, categoryId: 'food', type: 'need' }],
        }),
        'planner-2026-11': monthJson('2026-11', {
            income: 800000,
            expenses: [{ id: 'h3', date: '2026-11-10', description: 'Super', amount: 100000, categoryId: 'food', type: 'need' }],
        }),
        'planner-2026-12': monthJson('2026-12', {
            income: 800000,
            budgets: { food: 200000 },
            expenses: [
                { id: 'c1', date: '2026-12-07', description: 'Café', amount: 4000, categoryId: 'food', type: 'want', paymentMethod: 'qr', addedBy: 'Ana' },
                { id: 'c2', date: '2026-12-07', description: 'cafe', amount: 4500, categoryId: 'food', type: 'want', paymentMethod: 'qr', addedBy: 'Ana' },
                { id: 'c3', date: '2026-12-08', description: 'Kiosco', amount: 3000, categoryId: 'food', type: 'want', paymentMethod: 'cash', addedBy: 'Luis' },
                { id: 'c4', date: '2026-12-09', description: 'Panadería', amount: 4800, categoryId: 'food', type: 'want', paymentMethod: 'cash', addedBy: 'Luis' },
                { id: 'c5', date: '2026-12-10', description: 'Supermercado', amount: 150000, categoryId: 'food', type: 'need', paymentMethod: 'debit', addedBy: 'Ana' },
            ],
        }),
        'planner-2027-01': monthJson('2027-01', {
            maturities: [
                { id: 'f1', date: '2027-01-10', service: 'Notebook', card: 'Visa', amount: 120000, status: 'pending', type: 'want', seriesId: 's1', sequence: '6/6' },
                { id: 'f2', date: '2027-01-20', service: 'Internet', amount: 30000, status: 'pending', type: 'need' },
            ],
        }),
        'planner-2027-02': monthJson('2027-02', {
            maturities: [
                { id: 'f3', date: '2027-02-10', service: 'Celular', card: 'Master', amount: 320000, status: 'pending', type: 'want', seriesId: 's2', sequence: '2/3' },
            ],
        }),
    })

    const snap = buildBiSnapshot(db, '2026-12', CATEGORIES, new Date(2026, 11, 15))
    assert.equal(snap.pace.avg3mSpending, 100000)
    assert.equal(snap.pace.momSpendingDelta, 66300)
    assert.equal(snap.futureCommitments.totalNext6Months, 470000)
    assert.equal(snap.futureCommitments.peakMonth.key, '2027-02')
    assert.equal(snap.futureCommitments.endingSoon.length, 1)
    assert.equal(snap.futureCommitments.endingSoon[0].service, 'Notebook')
    assert.equal(snap.futureCommitments.months[0].installmentsTotal, 120000)
    assert.equal(snap.futureCommitments.months[0].otherTotal, 30000)

    // Hábitos
    assert.equal(snap.habits.topConcepts[0].label, 'Supermercado')
    assert.equal(snap.habits.topConcepts[1].count, 2) // Café + cafe normalizados
    assert.equal(snap.habits.smallExpenses.threshold, 5000)
    assert.equal(snap.habits.smallExpenses.count, 4) // 4000, 4500, 3000, 4800 <= 5000
    assert.equal(snap.habits.smallExpenses.total, 16300)
    assert.equal(snap.habits.byAuthor.length, 2)
    // 2026-12-07 es lunes (day 1) en hora local
    const monday = snap.habits.byWeekday.find(d => d.short === 'Lun')
    assert.equal(monday.amount, 8500)
    assert.ok(snap.insights.some(i => i.id === 'spike-food'))
    assert.ok(snap.insights.some(i => i.id === 'future-peak'))
})

test('simulateWhatIf reparte centavos exactos y determina veredictos', () => {
    const snap = {
        selectedMonth: '2026-12',
        current: { income: 500000, spending: 300000, projected: 200000 },
        pace: { avg3mSpending: 300000 },
        futureCommitments: {
            months: [
                { key: '2027-01', total: 0 },
                { key: '2027-02', total: 0 },
                { key: '2027-03', total: 0 },
                { key: '2027-04', total: 0 },
                { key: '2027-05', total: 0 },
                { key: '2027-06', total: 0 },
            ],
        },
    }

    const okSim = simulateWhatIf(snap, { amount: 100000, installments: 3, monthlySavingsDelta: 0 })
    assert.equal(okSim.monthlyInstallment, 33333.34)
    assert.equal(okSim.months[0].extraCost, 33333.34)
    assert.equal(okSim.months[1].extraCost, 33333.33)
    assert.equal(okSim.months[2].extraCost, 33333.33)
    assert.equal(okSim.months[3].extraCost, 0)
    assert.equal(okSim.verdict, 'Viable')

    const tightSim = simulateWhatIf(snap, { amount: 540000, installments: 3, monthlySavingsDelta: 0 })
    assert.equal(tightSim.verdict, 'Ajustado')

    const riskSim = simulateWhatIf(snap, { amount: 900000, installments: 3, monthlySavingsDelta: 0 })
    assert.equal(riskSim.verdict, 'Riesgo de déficit')
    assert.equal(riskSim.negativeMonths, 3)
})

test('helpers de IA arman payload, cachean diagnóstico y sanean gastos parseados', () => {
    const db = memoryDb({
        'planner-2026-12': monthJson('2026-12', {
            income: 600000,
            expenses: [{ id: 'e1', date: '2026-12-05', description: 'Alquiler', amount: 250000, categoryId: 'home', type: 'need' }],
        }),
    })
    const snap = buildBiSnapshot(db, '2026-12', CATEGORIES, new Date(2026, 11, 15))
    const payload = buildBiDiagnosisPayload(snap, CATEGORIES)
    const fp = hashDiagnosisPayload(payload)
    assert.equal(payload.month, '2026-12')
    assert.equal(typeof fp, 'string')

    const storage = memoryDb()
    assert.equal(loadCachedDiagnosis(storage, '2026-12', fp), null)
    saveCachedDiagnosis(storage, '2026-12', fp, { summary: 'Todo en orden' }, { remaining: 19, limit: 20 })
    assert.equal(loadCachedDiagnosis(storage, '2026-12', fp).data.summary, 'Todo en orden')
    assert.equal(loadCachedDiagnosis(storage, '2026-12', 'otro-hash'), null)

    const outMonth = applyParsedExpense(
        {
            description: 'Super',
            amount: 42500,
            date: '2026-11-30',
            categoryId: 'no-existe',
            type: 'need',
            paymentMethod: 'debit',
            card: 'Visa',
            mode: 'installments',
            installments: 6,
            confidence: 'alta',
        },
        { categories: CATEGORIES, cards: ['Visa'], selectedMonth: '2026-12', fallbackDate: '2026-12-15' },
    )
    assert.equal(outMonth.formPatch.date, '2026-12-15')
    assert.equal(outMonth.formPatch.categoryId, 'other')
    assert.equal(outMonth.formPatch.paymentMethod, 'credit')
    assert.equal(outMonth.formPatch.card, 'Visa')
    assert.equal(outMonth.mode, 'installments')
    assert.equal(outMonth.count, '6')
    assert.match(outMonth.note, /fuera del mes activo/)
})

test('BI atribuye pagos divididos por medio y excluye gastos de ahorros del ritmo variable', () => {
    const db = memoryDb({
        'planner-2026-12': monthJson('2026-12', {
            income: 800000,
            expenses: [
                {
                    id: 'sp1',
                    date: '2026-12-10',
                    description: 'Compra grande',
                    amount: 200000,
                    categoryId: 'housing',
                    type: 'need',
                    payments: [
                        { method: 'cash', amount: 80000 },
                        { method: 'transfer', amount: 120000 },
                    ],
                },
                {
                    id: 'sav1',
                    date: '2026-12-11',
                    description: 'Reparación',
                    amount: 150000,
                    categoryId: 'home',
                    type: 'need',
                    fromSavings: true,
                    paymentMethod: 'savings',
                },
            ],
        }),
    })
    const snap = buildBiSnapshot(db, '2026-12', CATEGORIES, new Date(2026, 11, 20))
    const cash = snap.habits.byPaymentMethod.find(p => p.label === 'Efectivo')
    const transfer = snap.habits.byPaymentMethod.find(p => p.label === 'Transferencia')
    const savingsMethod = snap.habits.byPaymentMethod.find(p => p.label === 'Ahorros')
    assert.equal(cash.amount, 80000)
    assert.equal(transfer.amount, 120000)
    assert.equal(savingsMethod.amount, 150000)
    // Solo los 200.000 de compra grande cuentan en el ritmo diario variable (200000 / 20 = 10000)
    assert.equal(snap.pace.dailyVariableAvg, 10000)
    assert.equal(snap.current.available, 600000)
})
