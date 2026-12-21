import test from 'node:test'
import assert from 'node:assert/strict'
import { createHandler } from './api/due-reminders.js'

const TEST_CONFIG = {
    supabaseUrl: 'https://test.supabase.co',
    serviceRoleKey: 'service-role-test',
    gmailUser: 'bot@example.com',
    gmailAppPassword: 'app-password-test',
    cronSecret: 'super-secret-cron',
    appUrl: 'https://planner-presupuest-app.vercel.app',
}

function mockRes() {
    const res = {
        statusCode: 200,
        headers: {},
        body: null,
        setHeader(k, v) { this.headers[k] = v },
        status(code) { this.statusCode = code; return this },
        json(payload) { this.body = payload; return this },
    }
    return res
}

test('GET /api/due-reminders rechaza cron secret ausente o inválido', async () => {
    const handler = createHandler({
        getConfig: () => TEST_CONFIG,
        createClient: () => { throw new Error('No debe llamar a Supabase') },
        createTransport: () => { throw new Error('No debe abrir SMTP') },
    })

    const resMissing = mockRes()
    await handler({ method: 'GET', headers: {} }, resMissing)
    assert.equal(resMissing.statusCode, 401)

    const resBad = mockRes()
    await handler({ method: 'GET', headers: { authorization: 'Bearer wrong-secret' } }, resBad)
    assert.equal(resBad.statusCode, 401)
})

test('GET /api/due-reminders aísla fallos por destinatario y cierra SMTP', async () => {
    const sentTo = []
    const logged = []
    let closed = false
    const origError = console.error
    console.error = () => {}
    try {
        const handler = createHandler({
            getConfig: () => TEST_CONFIG,
            createClient: () => ({
                rpc: async () => ({
                    data: [
                        { user_id: 'u1', email: 'fail@example.com', display_name: 'Fallo', space_id: 's1', maturity_id: 'm1', service: 'Luz', amount: 100, due_date: '2026-12-21', space_kind: 'personal' },
                        { user_id: 'u2', email: 'ok@example.com', display_name: 'Ok', space_id: 's2', maturity_id: 'm2', service: 'Gas', amount: 200, due_date: '2026-12-21', space_kind: 'personal' },
                    ],
                    error: null,
                }),
                from: () => ({
                    upsert: async rows => { logged.push(...rows); return { error: null } },
                }),
            }),
            createTransport: () => ({
                sendMail: async mail => {
                    if (mail.to === 'fail@example.com') throw new Error('SMTP bounce')
                    sentTo.push(mail.to)
                },
                close: () => { closed = true },
            }),
        })

        const res = mockRes()
        await handler({ method: 'GET', headers: { authorization: `Bearer ${TEST_CONFIG.cronSecret}` } }, res)
        assert.equal(res.statusCode, 200)
        assert.deepEqual(res.body, { ok: false, emailsSent: 1, remindersLogged: 1, failures: 1 })
        assert.deepEqual(sentTo, ['ok@example.com'])
        assert.equal(logged.length, 1)
        assert.equal(logged[0].user_id, 'u2')
        assert.equal(closed, true)
    } finally {
        console.error = origError
    }
})

test('POST /api/due-reminders valida JSON, JWT, cooldown y envía solo al usuario autenticado', async () => {
    const sent = []
    let closedCount = 0
    let slotAvailable = false

    const handler = createHandler({
        getConfig: () => TEST_CONFIG,
        createClient: () => ({
            auth: {
                getUser: async token => token === 'valid-jwt'
                    ? { data: { user: { id: 'u1', email: 'ana@example.com', user_metadata: { full_name: 'Ana' } } }, error: null }
                    : { data: { user: null }, error: new Error('invalid') },
            },
            rpc: async fn => {
                assert.equal(fn, 'claim_test_email_slot')
                return { data: slotAvailable, error: null }
            },
        }),
        createTransport: () => ({
            sendMail: async mail => { sent.push(mail) },
            close: () => { closedCount += 1 },
        }),
    })

    const resBadJson = mockRes()
    await handler({ method: 'POST', headers: { authorization: 'Bearer valid-jwt' }, body: '{malformed' }, resBadJson)
    assert.equal(resBadJson.statusCode, 400)

    const resNoToken = mockRes()
    await handler({ method: 'POST', headers: {}, body: { action: 'test' } }, resNoToken)
    assert.equal(resNoToken.statusCode, 401)

    const resCooldown = mockRes()
    await handler({ method: 'POST', headers: { authorization: 'Bearer valid-jwt' }, body: { action: 'test', to: 'otro@example.com' } }, resCooldown)
    assert.equal(resCooldown.statusCode, 429)
    assert.equal(sent.length, 0)

    slotAvailable = true
    const resOk = mockRes()
    await handler({ method: 'POST', headers: { authorization: 'Bearer valid-jwt' }, body: { action: 'test', to: 'otro@example.com' } }, resOk)
    assert.equal(resOk.statusCode, 200)
    assert.equal(sent.length, 1)
    assert.equal(sent[0].to, 'ana@example.com')
    assert.equal(closedCount, 1)
})

test('Método no permitido devuelve 405 y cabecera Allow', async () => {
    const handler = createHandler({ getConfig: () => TEST_CONFIG })
    const res = mockRes()
    await handler({ method: 'PUT', headers: {} }, res)
    assert.equal(res.statusCode, 405)
    assert.equal(res.headers.Allow, 'GET, POST')
})
