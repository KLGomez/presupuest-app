import test from 'node:test'
import assert from 'node:assert/strict'
import { register, removeExpense, defaultDate, totals, readMonth, saveMonth, restore, backup } from './src/utils/planner.ts'

const bill = {id:'a', amount:100, date:'2026-11-15', service:'Luz', type:'need', status:'pending'}
const month = {monthKey:'2026-11', income:200, budgets:{food:120}, expenses:[], maturities:[bill]}
const payment = {amount:100, date:bill.date, maturityId:'a', categoryId:'other', description:'Luz', type:'need'}

test('Confirmar una sola vez y revertir al eliminar', () => {
    const result = register(month, payment)
    assert.equal(month.maturities[0].status, 'pending')
    assert.equal(result.expenses.length, 1)
    assert.equal(result.maturities[0].status, 'paid')
    assert.equal(result.maturities[0].expenseId, result.expenses[0].id)
    assert.throws(() => register(result, payment))
    assert.deepEqual(removeExpense(result, result.expenses[0].id), month)
})

test('Fechas locales y límites del mes', () => {
    const now = new Date(2026, 11, 31, 23)
    assert.equal(defaultDate('2026-12', now), '2026-12-31')
    assert.equal(defaultDate('2026-11', now), '2026-11-01')
    for (const date of ['2026-12-01','2026-11-31','']) {
        assert.throws(() => register(month, {...payment, date}))
    }
})

test('Los filtros no alteran el saldo y se respetan centavos', () => {
    assert.deepEqual(totals({...month, filterType:'want', expenses:[{amount:0.1},{amount:0.2}]}),
        {totalExpensesAll:0.3,totalBudgeted:120,difference:119.7})
})

function memory() {
    const values = new Map()
    return {get length(){return values.size}, key:i=>[...values.keys()][i],
        getItem:k=>values.get(k) ?? null, setItem:(k,v)=>values.set(k,v), removeItem:k=>values.delete(k)}
}
const key = 'planner-2026-11'

test('Lectura dañada y escritura obsoleta conservan el original', () => {
    const db = memory()
    const snapshot = readMonth(db, month.monthKey)
    db.setItem(key,'{')
    assert.throws(() => readMonth(db, month.monthKey))
    assert.throws(() => saveMonth(db, snapshot, month))
    assert.equal(db.getItem(key),'{')
})

test('Respaldo selectivo, validación y restauración', () => {
    const db = memory()
    db.setItem('externo','privado')
    saveMonth(db, readMonth(db, month.monthKey), month)
    const copy = JSON.parse(JSON.stringify(backup(db)))
    assert.equal(JSON.stringify(copy).includes('privado'),false)
    const dest = memory()
    restore(dest, copy)
    assert.equal(readMonth(dest,month.monthKey).data.income,200)
    assert.throws(() => restore(dest,{...copy,entries:{[key]:{expenses:'x'}}}))
    assert.equal(dest.getItem(key),db.getItem(key))
})

test('Si falla la segunda escritura se recupera la primera', () => {
    const db = memory()
    db.setItem(key, 'original')
    const write = db.setItem
    db.setItem = (k,v) => {
        if (k !== key) throw new Error('Sin espacio')
        write(k,v)
    }
    assert.throws(() => restore(db, {version:1, entries:{
        [key]:month, 'planner-2026-12':{...month,monthKey:'2026-12',maturities:[]}
    }}), /Sin espacio/)
    assert.equal(db.getItem(key), 'original')
})

test('Rechaza vínculos rotos y claves ajenas al planner', () => {
    const db = memory()
    const broken = {...month,expenses:[{...payment,id:'b'}]}
    for (const entries of [{[key]:broken},{externo:month}]) {
        assert.throws(() => restore(db, {version:1, entries}))
    }
    assert.equal(db.length,0)
})

test('Un mes antiguo conserva gastos desfasados sin reescribirlos', () => {
    const db = memory()
    const raw = JSON.stringify({income:10,budgets:{},expenses:[{...payment,id:'old',maturityId:undefined,date:'2026-12-01'}]})
    db.setItem(key,raw)
    assert.equal(readMonth(db,month.monthKey).data.expenses[0].date,'2026-12-01')
    assert.equal(db.getItem(key),raw)
})

import { balances, schedule, saveSchedule, copyBudgets, editExpense, sumAmounts } from './src/utils/planner.ts'

const purchase = {description:'Compra', date:'2026-12-31', type:'need', amount:100, categoryId:'food', card:'Demo'}

test('Cuotas exactas, cruce de año y fin de mes', () => {
    const rows = schedule(purchase,'installments',4)
    assert.deepEqual(rows.map(r => r.date), ['2026-12-31','2027-01-31','2027-02-28','2027-03-31'])
    const thirds = schedule(purchase,'installments',3)
    assert.deepEqual(thirds.map(r => r.amount),[33.34,33.33,33.33])
    assert.equal(sumAmounts(thirds),100)
    assert.throws(() => schedule({...purchase,card:''},'installments',2))
    assert.throws(() => schedule(purchase,'monthly',61))
})

test('Repeticiones conservan el importe y no duplican pagos', () => {
    const db = memory()
    const first = saveSchedule(db,readMonth(db,'2026-12'),purchase,'monthly',3)
    assert.equal(balances(first.data).available,-100)
    const jan = readMonth(db,'2027-01').data
    assert.deepEqual(balances(jan), {income:0, available:0, pending:100, projected:-100, fromSavings:0})
    const paid = register(jan,{...purchase, date:jan.maturities[0].date, maturityId:jan.maturities[0].id})
    assert.deepEqual(balances(paid), {income:0, available:-100, pending:0, projected:-100, fromSavings:0})
    const edited = editExpense(paid, paid.expenses[0].id, {...paid.expenses[0],amount:95})
    assert.equal(edited.maturities[0].expenseId,edited.expenses[0].id)
    assert.equal(balances(edited).available,-95)
    assert.throws(() => editExpense(edited,edited.expenses[0].id,purchase))
})

test('No escribe una serie parcial si hay un mes dañado', () => {
    const db = memory()
    db.setItem('planner-2027-02','{')
    assert.throws(() => saveSchedule(db,readMonth(db,'2026-12'),purchase,'monthly',3))
    assert.equal(db.length,1)
})

test('Copiar el mes anterior conserva los valores propios incluso en enero', () => {
    const db = memory()
    db.setItem('planner-2026-12',JSON.stringify({income:100,budgets:{food:30,home:40,other:50},expenses:[]}))
    const current = {...readMonth(db,'2027-01').data,budgets:{food:0,home:12}}
    const result = copyBudgets(db,current)
    assert.deepEqual(result.budgets,{food:0,home:12,other:50})
    assert.equal(result.income,0)
})

test('Ingresos, metas, tarjetas y categorías sobreviven un respaldo', () => {
    const db = memory()
    const start = readMonth(db,'2026-12')
    const data = {...start.data,income:100,incomes:[{id:'i',name:'Extra',amount:30}],
        goals:[{id:'g',name:'Viaje',amount:500}]}
    db.setItem('planner-cards','["Demo"]')
    db.setItem('planner-categories','[{"name":"Viaje","color":"#abcdef","id":"food"}]')
    saveMonth(db,start,register(data,{...purchase,type:'savings',goalId:'g'}))
    const dest = memory()
    restore(dest,backup(db))
    assert.deepEqual(backup(dest),backup(db))
    const saved = readMonth(dest,'2026-12').data
    assert.equal(balances(saved).available,30)
    assert.equal(saved.expenses[0].goalId,saved.goals[0].id)
    assert.throws(() => saveMonth(dest,readMonth(dest,'2026-12'),{...saved,goals:[]}))
})

test('addedBy se preserva al registrar, editar y restaurar movimientos', () => {
    const db = memory()
    const start = readMonth(db,'2026-12')
    const saved = saveMonth(db, start, register(start.data, {...purchase, addedBy:'Ana'}))
    assert.equal(saved.data.expenses[0].addedBy, 'Ana')
    const edited = editExpense(saved.data, saved.data.expenses[0].id, {...saved.data.expenses[0], amount:150})
    assert.equal(edited.expenses[0].addedBy, 'Ana')
    const dest = memory()
    saveMonth(db, saved, edited)
    restore(dest, backup(db))
    assert.equal(readMonth(dest,'2026-12').data.expenses[0].addedBy, 'Ana')
})

import {annualReport,reportTables,summarize} from './src/utils/reports.ts'
import {CATEGORIES, paymentMethodLabel} from './src/utils/constants.ts'
import {excelBytes,pdfBytes} from './src/utils/exportReports.ts'

test('El informe distingue ahorro, pagos, meses ausentes y errores', () => {
    const db = memory()
    db.setItem(key,JSON.stringify({...month,expenses:[
        {...payment,maturityId:undefined,id:'1',type:'savings',amount:35},
        {...payment,maturityId:undefined,id:'2',amount:15}
    ]}))
    db.setItem('planner-2026-12','{')
    const report = annualReport(db,'2026-11',[])
    assert.equal(report.previous.state,'Sin datos')
    assert.equal(report.months[11].state,'Error de lectura')
    assert.equal(report.recorded.length,1)
    assert.deepEqual(report.total,{income:200, spending:15,savings:35,available:150,pending:100,budget:120})
    assert.equal(report.distribution[0].share,1)
    assert.equal(report.movements.length,2)
})

test('Enero compara con diciembre y excluye el año anterior del total', () => {
    const db = memory()
    db.setItem('planner-2025-12', JSON.stringify({income:100, expenses:[], budgets:{}}))
    const report = annualReport(db,'2026-01',[])
    assert.equal(report.previous.income,100)
    assert.equal(report.total.income,0)
})

test('La proyección usa solo gastos variables ya transcurridos', () => {
    const data = {...month, expenses:[
        {date:'2026-11-01',amount:10},
        {date:'2026-11-02',amount:15,sequence:'Mes 1/2'},
        {date:'2026-11-03',amount:10,type:'savings'},
        {date:'2026-11-04',amount:5,maturityId:'other'},
        {date:'2026-11-20',amount:10}
    ]}
    assert.equal(summarize(data,new Date(2026,10,10)).closing,30)
    assert.equal(summarize(data,new Date(2026,10,30)).closing,50)
    assert.equal(summarize(data,new Date(2027,0,1)).extra,0)
})

test('Excel conserva valores, fórmulas y conceptos como texto. PDF genera tablas', async () => {
    const { unzipSync, strFromU8 } = await import('fflate')
    const db = memory()
    db.setItem(key,JSON.stringify(register(month,{...payment,description:'=1+1'})))
    const report = annualReport(db,'2026-11',[])
    const files = unzipSync(await excelBytes(report))
    for (const part of ['[Content_Types].xml','_rels/.rels','xl/workbook.xml','xl/styles.xml','xl/worksheets/sheet1.xml','xl/worksheets/sheet2.xml','xl/worksheets/sheet3.xml']) {
        assert.ok(files[part], 'Falta ' + part)
    }
    const workbook = strFromU8(files['xl/workbook.xml'])
    assert.equal((workbook.match(/<sheet /g) || []).length, 3)
    assert.match(workbook, /name="Resumen"/)
    assert.match(workbook, /name="Categorías"/)
    assert.match(workbook, /name="Movimientos"/)
    const summary = strFromU8(files['xl/worksheets/sheet1.xml'])
    assert.match(summary, /<c r="E14"[^>]*><f>B14-C14-D14<\/f>/)
    assert.match(summary, /<c r="E16"[^>]*><f>SUM\(E4:E15\)<\/f><v>100<\/v><\/c>/)
    const categories = strFromU8(files['xl/worksheets/sheet2.xml'])
    assert.match(categories, /IF\(Resumen!\$G\$16=0,0,B4\/Resumen!\$G\$16\)/)
    assert.match(categories, /<autoFilter /)
    const movements = strFromU8(files['xl/worksheets/sheet3.xml'])
    assert.match(movements, /<c r="C4"[^>]*t="inlineStr"><is><t xml:space="preserve">=1\+1<\/t><\/is><\/c>/)
    assert.equal(movements.includes('<f>'), false)
    const pdf = new TextDecoder().decode(await pdfBytes(report))
    assert.match(pdf,/^%PDF/)
    assert.match(pdf,/\/Count 3\b/)
})

import { cardPortion, editMaturity, removeSeriesPending, renameCardInDb, savingsPortion, scheduleMaturities, saveMaturitySchedule } from './src/utils/planner.ts'

test('scheduleMaturities y saveMaturitySchedule ajustan fin de mes, son atómicos y compatibles con removeSeriesPending', () => {
    const rent = { service: 'Alquiler', amount: 450000, type: 'need', date: '2027-01-31' }
    const planned = scheduleMaturities(rent, 4)
    assert.deepEqual(planned.map(m => m.date), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30'])
    assert.deepEqual(planned.map(m => m.sequence), ['Mes 1/4', 'Mes 2/4', 'Mes 3/4', 'Mes 4/4'])
    assert.equal(new Set(planned.map(m => m.seriesId)).size, 1)
    assert.throws(() => scheduleMaturities(rent, 1))
    assert.throws(() => scheduleMaturities(rent, 61))

    const db = memory()
    const saved = saveMaturitySchedule(db, readMonth(db, '2027-01'), rent, 4)
    assert.equal(saved.count, 4)
    assert.equal(readMonth(db, '2027-02').data.maturities[0].date, '2027-02-28')
    assert.equal(readMonth(db, '2027-04').data.maturities[0].date, '2027-04-30')

    // Compatible con eliminación de serie
    const seriesId = readMonth(db, '2027-01').data.maturities[0].seriesId
    const removed = removeSeriesPending(db, '2027-01', seriesId)
    assert.equal(removed.removedCount, 4)
    assert.equal(readMonth(db, '2027-01').data.maturities.length, 0)
    assert.equal(readMonth(db, '2027-04').data.maturities.length, 0)

    // No escribe nada si un mes futuro está corrupto
    const db2 = memory()
    db2.setItem('planner-2027-03', '{roto')
    assert.throws(() => saveMaturitySchedule(db2, readMonth(db2, '2027-01'), rent, 4))
    assert.equal(db2.getItem('planner-2027-01'), null)
    assert.equal(db2.getItem('planner-2027-02'), null)
})

test('editMaturity actualiza vencimientos pendientes y rechaza pagados o fuera de mes', () => {
    const edited = editMaturity(month, 'a', { service: '  Luz EDESUR ', amount: 150.5, date: '2026-11-22', type: 'debt' })
    assert.deepEqual(edited.maturities[0], {
        id: 'a',
        service: 'Luz EDESUR',
        amount: 150.5,
        date: '2026-11-22',
        type: 'debt',
        status: 'pending',
    })
    assert.throws(() => editMaturity(month, 'a', { service: 'Luz', amount: 150, date: '2026-12-01', type: 'need' }))
    const paid = register(month, payment)
    assert.throws(() => editMaturity(paid, 'a', { service: 'Luz', amount: 150, date: '2026-11-22', type: 'need' }))
})

test('removeSeriesPending borra cuotas pendientes futuras, conserva pagados y aborta si un mes está dañado', () => {
    const db = memory()
    saveSchedule(db, readMonth(db, '2026-12'), purchase, 'installments', 3)
    const dec = readMonth(db, '2026-12').data
    const seriesId = dec.expenses[0].seriesId
    const res = removeSeriesPending(db, '2026-12', seriesId)
    assert.equal(res.removedCount, 2)
    assert.equal(readMonth(db, '2026-12').data.expenses.length, 1)
    assert.equal(readMonth(db, '2027-01').data.maturities.length, 0)
    assert.equal(readMonth(db, '2027-02').data.maturities.length, 0)

    const db2 = memory()
    saveSchedule(db2, readMonth(db2, '2026-12'), purchase, 'installments', 3)
    const series2 = readMonth(db2, '2026-12').data.expenses[0].seriesId
    db2.setItem('planner-2027-02', '{roto')
    assert.throws(() => removeSeriesPending(db2, '2026-12', series2))
    assert.equal(readMonth(db2, '2027-01').data.maturities.length, 1)
})

test('renameCardInDb renombra en catálogo y en múltiples meses de forma atómica', () => {
    const db = memory()
    db.setItem('planner-cards', JSON.stringify(['Demo', 'Otra']))
    saveSchedule(db, readMonth(db, '2026-12'), purchase, 'installments', 3)
    const snapshot = {
        ...readMonth(db, '2026-12'),
        cards: ['Demo', 'Otra'],
        cardRaw: db.getItem('planner-cards'),
    }
    assert.throws(() => renameCardInDb(db, snapshot, 'Demo', 'Visa 2'))
    assert.throws(() => renameCardInDb(db, snapshot, 'Demo', 'otra'))
    const result = renameCardInDb(db, snapshot, 'Demo', 'Visa Titular')
    assert.deepEqual(result.cards, ['Visa Titular', 'Otra'])
    assert.equal(JSON.parse(db.getItem('planner-cards'))[0], 'Visa Titular')
    assert.equal(readMonth(db, '2026-12').data.expenses[0].card, 'Visa Titular')
    assert.equal(readMonth(db, '2027-01').data.maturities[0].card, 'Visa Titular')
    assert.equal(readMonth(db, '2027-02').data.maturities[0].card, 'Visa Titular')
})

import {formatCurrency} from './src/utils/formatters.ts'

test('Los centavos conservan siempre dos cifras y los pesos enteros quedan compactos',()=>{
    assert.match(formatCurrency(42599.9),/42\.599,90$/)
    assert.match(formatCurrency(1200000),/1\.200\.000$/)
})

test('paymentMethod se valida, persiste y se exporta bajo Medio de pago', () => {
    assert.equal(paymentMethodLabel({ card: 'Visa' }), 'Visa')
    assert.equal(paymentMethodLabel({ paymentMethod: 'credit', card: 'Master' }), 'Master')
    assert.equal(paymentMethodLabel({ paymentMethod: 'transfer' }), 'Transferencia')
    assert.equal(paymentMethodLabel({ paymentMethod: 'qr' }), 'QR / Billetera virtual')
    assert.equal(paymentMethodLabel({ paymentMethod: 'cash' }), 'Efectivo')
    assert.equal(paymentMethodLabel({}), '')

    assert.throws(() => schedule({ ...purchase, paymentMethod: 'credit', card: '' }, 'installments', 2))

    const db = memory()
    const start = readMonth(db, '2026-12')
    const saved = saveMonth(db, start, register(start.data, {
        amount: 2500, description: 'Almuerzo', date: '2026-12-10',
        categoryId: 'food', type: 'need', paymentMethod: 'transfer', card: '',
    }))
    assert.equal(saved.data.expenses[0].paymentMethod, 'transfer')
    const edited = editExpense(saved.data, saved.data.expenses[0].id, {
        ...saved.data.expenses[0], paymentMethod: 'qr', card: '',
    })
    assert.equal(edited.expenses[0].paymentMethod, 'qr')
    saveMonth(db, saved, edited)

    const scheduled = saveSchedule(db, readMonth(db, '2026-12'), {
        amount: 5000, description: 'Gimnasio', date: '2026-12-15',
        categoryId: 'health', type: 'need', paymentMethod: 'auto_debit', card: '',
    }, 'monthly', 2)
    assert.equal(scheduled.data.expenses.find(e => e.description === 'Gimnasio').paymentMethod, 'auto_debit')
    assert.equal(readMonth(db, '2027-01').data.maturities[0].paymentMethod, 'auto_debit')

    const dest = memory()
    restore(dest, backup(db))
    const report = annualReport(dest, '2026-12', [{ id: 'food', name: 'Comida' }, { id: 'health', name: 'Salud' }])
    const movTable = reportTables(report).find(t => t.name === 'Movimientos')
    assert.equal(movTable.headers[5], 'Medio de pago')
    assert.ok(movTable.rows.some(r => r[2] === 'Almuerzo' && r[5] === 'QR / Billetera virtual'))
    assert.ok(movTable.rows.some(r => r[2] === 'Gimnasio' && r[5] === 'Débito automático'))
})

test('Vivienda, descuento de ahorros y pagos divididos mantienen invariantes exactas', () => {
    assert.ok(CATEGORIES.some(c => c.id === 'housing' && c.name === 'Vivienda'))

    const db = memory()
    const snap = readMonth(db, '2026-12')
    const base = {
        ...snap.data,
        income: 500000,
        goals: [{ id: 'g1', name: 'Fondo emergencia', amount: 300000 }],
        cards: ['Visa'],
    }
    const withSavingsDeposit = register(base, {
        amount: 200000, description: 'Aporte fondo', date: '2026-12-01',
        categoryId: 'savings', type: 'savings', goalId: 'g1',
    })
    const withHousingFromSavings = register(withSavingsDeposit, {
        amount: 120000, description: 'Seña alquiler', date: '2026-12-05',
        categoryId: 'housing', type: 'need', fromSavings: true, paymentMethod: 'savings', goalId: 'g1',
    })
    const withSplit = register(withHousingFromSavings, {
        amount: 100000, description: 'Heladera', date: '2026-12-10',
        categoryId: 'home', type: 'need', paymentMethod: '', card: '',
        payments: [
            { method: 'cash', amount: 30000 },
            { method: 'credit', card: 'Visa', amount: 45000 },
            { method: 'savings', amount: 25000 },
        ],
    })
    const saved = saveMonth(db, snap, withSplit)
    const bal = balances(saved.data)
    // Aporte 200.000 sí resta del ingreso; vivienda 120.000 (100% ahorros) no; heladera solo resta 75.000 (30k + 45k)
    assert.equal(bal.fromSavings, 145000)
    assert.equal(bal.available, 225000)
    assert.equal(bal.projected, 225000)

    const splitExp = saved.data.expenses.find(e => e.description === 'Heladera')
    assert.equal(savingsPortion(splitExp), 25000)
    assert.equal(cardPortion(splitExp, 'Visa'), 45000)
    assert.equal(paymentMethodLabel(splitExp), 'Efectivo + Visa +1')

    // Validación: rechaza pago dividido cuya suma no coincida con el total
    assert.throws(() => saveMonth(db, saved, register(saved.data, {
        amount: 10000, description: 'Mal split', date: '2026-12-12',
        categoryId: 'other', type: 'want',
        payments: [{ method: 'cash', amount: 4000 }, { method: 'debit', amount: 5000 }],
    })))

    // Validación: rechaza fromSavings en type='savings'
    assert.throws(() => saveMonth(db, saved, register(saved.data, {
        amount: 5000, description: 'Incoherente', date: '2026-12-12',
        categoryId: 'savings', type: 'savings', fromSavings: true,
    })))

    // renameCardInDb también actualiza tarjetas dentro de payments
    db.setItem('planner-cards', JSON.stringify(['Visa']))
    const renamed = renameCardInDb(db, {
        ...saved,
        cards: ['Visa'],
        cardRaw: JSON.stringify(['Visa']),
    }, 'Visa', 'Visa Gal')
    assert.equal(cardPortion(renamed.current.data.expenses.find(e => e.description === 'Heladera'), 'Visa Gal'), 45000)
})

import {
    addCategoryInDb,
    updateCategoryInDb,
    removeCategoryInDb,
    addCardInDb,
    removeCardInDb,
} from './src/utils/planner.ts'

test('Catálogo de categorías: alta, edición, borrado, duplicados, protegidas y lock optimista', () => {
    const db = memory()
    const initialCategories = [
        { id: 'food', name: 'Comida', color: '#111111' },
        { id: 'other', name: 'Otros', color: '#222222' },
    ]
    const initialRaw = JSON.stringify(initialCategories)
    db.setItem('planner-categories', initialRaw)
    const snap0 = { categories: initialCategories, categoryRaw: initialRaw }

    // Alta válida (recorta espacios)
    const added = addCategoryInDb(db, snap0, '  Mascotas  ', '  #33aa55  ')
    assert.equal(added.categories.length, 3)
    const pet = added.categories[2]
    assert.equal(pet.name, 'Mascotas')
    assert.equal(pet.color, '#33aa55')
    assert.equal(db.getItem('planner-categories'), added.categoryRaw)

    // Rechaza duplicado case-insensitive y vacíos
    assert.throws(() => addCategoryInDb(db, added, 'mascotas', '#444444'))
    assert.throws(() => addCategoryInDb(db, added, '   ', '#444444'))
    assert.throws(() => addCategoryInDb(db, added, 'Viajes', '   '))

    // Edición válida: cambia nombre y conserva color si se omite
    const renamedOnly = updateCategoryInDb(db, added, pet.id, '  Animales ')
    assert.equal(renamedOnly.categories[2].name, 'Animales')
    assert.equal(renamedOnly.categories[2].color, '#33aa55')

    // Edición válida: cambia nombre y color
    const recolored = updateCategoryInDb(db, renamedOnly, pet.id, 'Animales', '#ff5500')
    assert.equal(recolored.categories[2].color, '#ff5500')

    // Rechaza edición con nombre vacío, duplicado o id inexistente
    assert.throws(() => updateCategoryInDb(db, recolored, pet.id, '   '))
    assert.throws(() => updateCategoryInDb(db, recolored, pet.id, 'comida'))
    assert.throws(() => updateCategoryInDb(db, recolored, 'inexistente', 'Nueva'))

    // Rechaza borrar categoría protegida (Set y array) o inexistente
    assert.throws(() => removeCategoryInDb(db, recolored, 'food', new Set(['food'])))
    assert.throws(() => removeCategoryInDb(db, recolored, 'other', ['other']))
    assert.throws(() => removeCategoryInDb(db, recolored, 'no-existe', []))

    // Borrado válido de categoría no protegida
    const removed = removeCategoryInDb(db, recolored, pet.id, ['food', 'other'])
    assert.equal(removed.categories.length, 2)
    assert.equal(db.getItem('planner-categories'), removed.categoryRaw)

    // Rechaza borrar la última categoría
    const oneLeft = removeCategoryInDb(db, removed, 'other', ['food'])
    assert.equal(oneLeft.categories.length, 1)
    assert.throws(() => removeCategoryInDb(db, oneLeft, 'food', []))

    // Rechaza lock optimista desactualizado sin corromper db
    const staleRaw = JSON.stringify([{ id: 'external', name: 'Externa', color: '#000000' }])
    db.setItem('planner-categories', staleRaw)
    assert.throws(() => addCategoryInDb(db, oneLeft, 'Nueva', '#123456'))
    assert.throws(() => updateCategoryInDb(db, oneLeft, 'food', 'Modificada'))
    assert.throws(() => removeCategoryInDb(db, removed, 'other', []))
    assert.equal(db.getItem('planner-categories'), staleRaw)
})

test('Catálogo de tarjetas: alta, borrado, duplicados y lock optimista', () => {
    const db = memory()
    const snap0 = { cards: [], cardRaw: null }

    // Alta válida (recorta espacios)
    const added1 = addCardInDb(db, snap0, '  Visa  ')
    assert.deepEqual(added1.cards, ['Visa'])
    assert.equal(db.getItem('planner-cards'), added1.cardRaw)

    const added2 = addCardInDb(db, added1, 'Master')
    assert.deepEqual(added2.cards, ['Visa', 'Master'])

    // Rechaza duplicado case-insensitive y vacío
    assert.throws(() => addCardInDb(db, added2, 'visa'))
    assert.throws(() => addCardInDb(db, added2, '   '))

    // Borrado válido
    const removed = removeCardInDb(db, added2, 'Visa')
    assert.deepEqual(removed.cards, ['Master'])
    assert.equal(db.getItem('planner-cards'), removed.cardRaw)

    // Lock optimista desactualizado no corrompe el valor previo en db
    const staleRaw = JSON.stringify(['Amex'])
    db.setItem('planner-cards', staleRaw)
    assert.throws(() => addCardInDb(db, removed, 'Naranja'))
    assert.throws(() => removeCardInDb(db, added2, 'Master'))
    assert.equal(db.getItem('planner-cards'), staleRaw)
})
