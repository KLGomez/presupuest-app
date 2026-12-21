import { timingSafeEqual } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { buildDueReminderEmail, buildTestReminderEmail, groupNotificationsByUser, safeAppUrl } from './_email.js'

const DEFAULT_SUPABASE_URL = 'https://oqqfxpgazlqicbnitpwh.supabase.co'
const BREVO_EMAIL_ENDPOINT = 'https://api.brevo.com/v3/smtp/email'

function verifyBearerSecret(authHeader, secret) {
    if (!authHeader || !secret) return false
    const expected = Buffer.from(`Bearer ${secret}`, 'utf8')
    const received = Buffer.from(String(authHeader), 'utf8')
    if (expected.length !== received.length) return false
    return timingSafeEqual(expected, received)
}

function getServerConfig() {
    const supabaseUrl = String(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL).trim()
    const serviceRoleKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()
    const brevoApiKey = String(process.env.BREVO_API_KEY || '').trim()
    const senderEmail = String(process.env.BREVO_SENDER_EMAIL || process.env.GMAIL_USER || '').trim()
    const senderName = String(process.env.BREVO_SENDER_NAME || 'PresupuestApp').trim() || 'PresupuestApp'
    const cronSecret = String(process.env.CRON_SECRET || '').trim()
    const appUrl = safeAppUrl(process.env.APP_URL)
    return { supabaseUrl, serviceRoleKey, brevoApiKey, senderEmail, senderName, cronSecret, appUrl }
}

export async function sendBrevoEmail({
    apiKey,
    senderEmail,
    senderName = 'PresupuestApp',
    to,
    toName,
    subject,
    text,
    html,
    fetchImpl = fetch,
}) {
    const recipient = { email: to }
    if (toName) recipient.name = String(toName).slice(0, 120)
    const response = await fetchImpl(BREVO_EMAIL_ENDPOINT, {
        method: 'POST',
        headers: {
            accept: 'application/json',
            'content-type': 'application/json',
            'api-key': apiKey,
        },
        body: JSON.stringify({
            sender: { name: senderName, email: senderEmail },
            to: [recipient],
            subject,
            htmlContent: html,
            textContent: text,
        }),
        signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) {
        let detail = ''
        try {
            const raw = await response.text()
            if (raw) {
                try {
                    const parsed = JSON.parse(raw)
                    detail = [parsed?.code, parsed?.message].filter(Boolean).join(': ')
                } catch {
                    detail = raw
                }
            }
        } catch { /* Sin detalle adicional */ }
        const safeDetail = detail ? ` — ${String(detail).slice(0, 200)}` : ''
        throw new Error(`Brevo API respondió ${response.status}${safeDetail}`)
    }
    return response.json().catch(() => ({}))
}

export function createHandler({
    createClient: makeClient = createClient,
    sendEmail = sendBrevoEmail,
    getConfig = getServerConfig,
} = {}) {
    return async function handler(req, res) {
        const cfg = getConfig()

        if (req.method === 'GET') {
            if (!cfg.cronSecret || !cfg.serviceRoleKey || !cfg.brevoApiKey || !cfg.senderEmail) {
                return res.status(503).json({ error: 'Faltan variables de entorno de correo o Supabase en el servidor.' })
            }
            if (!verifyBearerSecret(req.headers.authorization, cfg.cronSecret)) {
                return res.status(401).json({ error: 'No autorizado.' })
            }
            try {
                const supabaseAdmin = makeClient(cfg.supabaseUrl, cfg.serviceRoleKey, {
                    auth: { persistSession: false, autoRefreshToken: false },
                })
                const { data: rows, error } = await supabaseAdmin.rpc('due_maturities_to_notify')
                if (error) throw error

                const groups = groupNotificationsByUser(rows || [])
                if (!groups.length) {
                    return res.status(200).json({ ok: true, emailsSent: 0, remindersLogged: 0, failures: 0 })
                }

                let emailsSent = 0
                let remindersLogged = 0
                let failures = 0

                for (const group of groups) {
                    try {
                        const email = buildDueReminderEmail({
                            displayName: group.display_name,
                            items: group.items,
                            appUrl: cfg.appUrl,
                        })
                        await sendEmail({
                            apiKey: cfg.brevoApiKey,
                            senderEmail: cfg.senderEmail,
                            senderName: cfg.senderName,
                            to: group.email,
                            toName: group.display_name,
                            subject: email.subject,
                            text: email.text,
                            html: email.html,
                        })
                        emailsSent += 1

                        const logRows = group.items.map(item => ({
                            user_id: group.user_id,
                            space_id: item.space_id,
                            maturity_id: item.maturity_id,
                            due_date: item.due_date,
                        }))
                        const { error: logError } = await supabaseAdmin
                            .from('maturity_email_logs')
                            .upsert(logRows, { onConflict: 'user_id,space_id,maturity_id,due_date', ignoreDuplicates: true })
                        if (logError) throw logError
                        remindersLogged += logRows.length
                    } catch (groupErr) {
                        failures += 1
                        console.error('due-reminders user error:', group.user_id, groupErr?.message || groupErr)
                    }
                }

                if (failures > 0 && emailsSent === 0) {
                    return res.status(500).json({
                        ok: false,
                        error: 'No se pudieron enviar los recordatorios.',
                        emailsSent,
                        remindersLogged,
                        failures,
                    })
                }
                return res.status(200).json({
                    ok: failures === 0,
                    emailsSent,
                    remindersLogged,
                    failures,
                })
            } catch (err) {
                console.error('due-reminders cron error:', err?.message || err)
                return res.status(500).json({ error: 'No se pudieron enviar los recordatorios.' })
            }
        }

        if (req.method === 'POST') {
            let body
            try {
                body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {})
            } catch {
                return res.status(400).json({ error: 'Cuerpo de solicitud inválido.' })
            }
            if (!body || typeof body !== 'object' || body.action !== 'test') {
                return res.status(400).json({ error: 'Acción no válida.' })
            }
            if (!cfg.serviceRoleKey || !cfg.brevoApiKey || !cfg.senderEmail) {
                return res.status(503).json({ error: 'El envío por correo aún no está configurado en el servidor.' })
            }
            const authHeader = String(req.headers.authorization || '')
            const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
            if (!token) {
                return res.status(401).json({ error: 'Iniciá sesión para enviar un correo de prueba.' })
            }
            try {
                const supabaseAdmin = makeClient(cfg.supabaseUrl, cfg.serviceRoleKey, {
                    auth: { persistSession: false, autoRefreshToken: false },
                })
                const { data: userData, error: authError } = await supabaseAdmin.auth.getUser(token)
                if (authError || !userData?.user?.email) {
                    return res.status(401).json({ error: 'Sesión inválida o sin correo verificado.' })
                }
                const user = userData.user
                const { data: claimed, error: claimError } = await supabaseAdmin.rpc('claim_test_email_slot', {
                    target_user_id: user.id,
                    cooldown_seconds: 300,
                })
                if (claimError) {
                    if (claimError.code === 'PGRST202' || claimError.code === '42883') {
                        console.warn('claim_test_email_slot no disponible; aplicá la migración de endurecimiento.')
                    } else {
                        throw claimError
                    }
                } else if (claimed === false) {
                    return res.status(429).json({ error: 'Esperá unos minutos antes de enviar otro correo de prueba.' })
                }

                const displayName = user.user_metadata?.full_name || user.user_metadata?.name || user.email.split('@')[0]
                const email = buildTestReminderEmail({ displayName, appUrl: cfg.appUrl })
                await sendEmail({
                    apiKey: cfg.brevoApiKey,
                    senderEmail: cfg.senderEmail,
                    senderName: cfg.senderName,
                    to: user.email,
                    toName: displayName,
                    subject: email.subject,
                    text: email.text,
                    html: email.html,
                })
                return res.status(200).json({ ok: true, message: 'Correo de prueba enviado a tu casilla.' })
            } catch (err) {
                console.error('due-reminders test error:', err?.message || err)
                return res.status(500).json({ error: 'No se pudo enviar el correo de prueba. Revisá la configuración de Brevo en el servidor.' })
            }
        }

        res.setHeader('Allow', 'GET, POST')
        return res.status(405).json({ error: 'Método no permitido.' })
    }
}

export default createHandler()
