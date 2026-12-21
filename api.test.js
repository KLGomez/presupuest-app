import test from 'node:test'
import assert from 'node:assert/strict'
import { createHandler, sendBrevoEmail } from './api/due-reminders.js'

const TEST_CONFIG = {
    supabaseUrl: 'https://test.supabase.co',
    serviceRoleKey: 'service-role-test',
    brevoApiKey: 'brevo-key-test',
    senderEmail: 'avisos@example.com',
    senderName: 'PresupuestApp',
    cronSecret: 'super-secret-cron',
    appUrl: 'https://planner-presupuestapp.vercel.app',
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
        sendEmail: () => { throw new Error('No debe enviar correos') },
    })

    const resMissing = mockRes()
    await handler({ method: 'GET', headers: {} }, resMissing)
    assert.equal(resMissing.statusCode, 401)

    const resBad = mockRes()
    await handler({ method: 'GET', headers: { authorization: 'Bearer wrong-secret' } }, resBad)
    assert.equal(resBad.statusCode, 401)
})

test('GET /api/due-reminders aísla fallos por destinatario y continúa con el resto', async () => {
    const sentTo = []
    const logged = []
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
            sendEmail: async mail => {
                if (mail.to === 'fail@example.com') throw new Error('Brevo bounce')
                sentTo.push(mail.to)
            },
        })

        const res = mockRes()
        await handler({ method: 'GET', headers: { authorization: `Bearer ${TEST_CONFIG.cronSecret}` } }, res)
        assert.equal(res.statusCode, 200)
        assert.deepEqual(res.body, { ok: false, emailsSent: 1, remindersLogged: 1, failures: 1 })
        assert.deepEqual(sentTo, ['ok@example.com'])
        assert.equal(logged.length, 1)
        assert.equal(logged[0].user_id, 'u2')
    } finally {
        console.error = origError
    }
})

test('POST /api/due-reminders valida JSON, JWT, cooldown y envía solo al usuario autenticado', async () => {
    const sent = []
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
        sendEmail: async mail => { sent.push(mail) },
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
    assert.equal(sent[0].senderEmail, 'avisos@example.com')
})

test('sendBrevoEmail envía solicitud HTTP válida a Brevo y reporta errores', async () => {
    const calls = []
    await sendBrevoEmail({
        apiKey: 'xkeysib-test',
        senderEmail: 'avisos@example.com',
        senderName: 'PresupuestApp',
        to: 'ana@example.com',
        toName: 'Ana',
        subject: 'Hola',
        text: 'Texto',
        html: '<p>HTML</p>',
        fetchImpl: async (url, init) => {
            calls.push({ url, init })
            return { ok: true, json: async () => ({ messageId: '<123>' }) }
        },
    })

    assert.equal(calls.length, 1)
    assert.equal(calls[0].url, 'https://api.brevo.com/v3/smtp/email')
    assert.equal(calls[0].init.method, 'POST')
    assert.equal(calls[0].init.headers['api-key'], 'xkeysib-test')
    assert.deepEqual(JSON.parse(calls[0].init.body), {
        sender: { name: 'PresupuestApp', email: 'avisos@example.com' },
        to: [{ email: 'ana@example.com', name: 'Ana' }],
        subject: 'Hola',
        htmlContent: '<p>HTML</p>',
        textContent: 'Texto',
    })

    await assert.rejects(
        () => sendBrevoEmail({
            apiKey: 'xkeysib-bad',
            senderEmail: 'avisos@example.com',
            to: 'ana@example.com',
            subject: 'Hola',
            text: 'Texto',
            html: '<p>HTML</p>',
            fetchImpl: async () => ({
                ok: false,
                status: 401,
                text: async () => JSON.stringify({ code: 'unauthorized', message: 'Key not found' }),
            }),
        }),
        /Brevo API respondió 401 — unauthorized: Key not found/,
    )
})

test('Método no permitido devuelve 405 y cabecera Allow', async () => {
    const handler = createHandler({ getConfig: () => TEST_CONFIG })
    const res = mockRes()
    await handler({ method: 'PUT', headers: {} }, res)
    assert.equal(res.statusCode, 405)
    assert.equal(res.headers.Allow, 'GET, POST')
})
