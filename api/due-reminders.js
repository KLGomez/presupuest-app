import { timingSafeEqual } from 'node:crypto'
import nodemailer from 'nodemailer'
import { createClient } from '@supabase/supabase-js'
import { buildDueReminderEmail, buildTestReminderEmail, groupNotificationsByUser, safeAppUrl } from './_email.js'

const DEFAULT_SUPABASE_URL = 'https://oqqfxpgazlqicbnitpwh.supabase.co'

function verifyBearerSecret(authHeader, secret) {
    if (!authHeader || !secret) return false
    const expected = Buffer.from(`Bearer ${secret}`, 'utf8')
    const received = Buffer.from(String(authHeader), 'utf8')
    if (expected.length !== received.length) return false
    return timingSafeEqual(expected, received)
}

function getServerConfig() {
    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || ''
    const gmailUser = process.env.GMAIL_USER || ''
    const gmailAppPassword = process.env.GMAIL_APP_PASSWORD || ''
    const cronSecret = process.env.CRON_SECRET || ''
    const appUrl = safeAppUrl(process.env.APP_URL)
    return { supabaseUrl, serviceRoleKey, gmailUser, gmailAppPassword, cronSecret, appUrl }
}

function createTransport(gmailUser, gmailAppPassword) {
    return nodemailer.createTransport({
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        auth: {
            user: gmailUser,
            pass: gmailAppPassword,
        },
    })
}

export default async function handler(req, res) {
    const cfg = getServerConfig()

    if (req.method === 'GET') {
        if (!cfg.cronSecret || !cfg.serviceRoleKey || !cfg.gmailUser || !cfg.gmailAppPassword) {
            return res.status(503).json({ error: 'Faltan variables de entorno de correo o Supabase en el servidor.' })
        }
        if (!verifyBearerSecret(req.headers.authorization, cfg.cronSecret)) {
            return res.status(401).json({ error: 'No autorizado.' })
        }
        try {
            const supabaseAdmin = createClient(cfg.supabaseUrl, cfg.serviceRoleKey, {
                auth: { persistSession: false, autoRefreshToken: false },
            })
            const { data: rows, error } = await supabaseAdmin.rpc('due_maturities_to_notify')
            if (error) throw error

            const groups = groupNotificationsByUser(rows || [])
            if (!groups.length) {
                return res.status(200).json({ ok: true, emailsSent: 0, remindersLogged: 0 })
            }

            const transporter = createTransport(cfg.gmailUser, cfg.gmailAppPassword)
            let emailsSent = 0
            let remindersLogged = 0

            for (const group of groups) {
                const email = buildDueReminderEmail({
                    displayName: group.display_name,
                    items: group.items,
                    appUrl: cfg.appUrl,
                })
                await transporter.sendMail({
                    from: `PresupuestApp <${cfg.gmailUser}>`,
                    to: group.email,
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
            }

            return res.status(200).json({ ok: true, emailsSent, remindersLogged })
        } catch (err) {
            console.error('due-reminders cron error:', err?.message || err)
            return res.status(500).json({ error: 'No se pudieron enviar los recordatorios.' })
        }
    }

    if (req.method === 'POST') {
        const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {})
        if (body.action !== 'test') {
            return res.status(400).json({ error: 'Acción no válida.' })
        }
        if (!cfg.serviceRoleKey || !cfg.gmailUser || !cfg.gmailAppPassword) {
            return res.status(503).json({ error: 'El envío por correo aún no está configurado en el servidor.' })
        }
        const authHeader = String(req.headers.authorization || '')
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
        if (!token) {
            return res.status(401).json({ error: 'Iniciá sesión para enviar un correo de prueba.' })
        }
        try {
            const supabaseAdmin = createClient(cfg.supabaseUrl, cfg.serviceRoleKey, {
                auth: { persistSession: false, autoRefreshToken: false },
            })
            const { data: userData, error: authError } = await supabaseAdmin.auth.getUser(token)
            if (authError || !userData?.user?.email) {
                return res.status(401).json({ error: 'Sesión inválida o sin correo verificado.' })
            }
            const user = userData.user
            const displayName = user.user_metadata?.full_name || user.user_metadata?.name || user.email.split('@')[0]
            const email = buildTestReminderEmail({ displayName, appUrl: cfg.appUrl })
            const transporter = createTransport(cfg.gmailUser, cfg.gmailAppPassword)
            await transporter.sendMail({
                from: `PresupuestApp <${cfg.gmailUser}>`,
                to: user.email,
                subject: email.subject,
                text: email.text,
                html: email.html,
            })
            return res.status(200).json({ ok: true, message: 'Correo de prueba enviado a tu casilla.' })
        } catch (err) {
            console.error('due-reminders test error:', err?.message || err)
            return res.status(500).json({ error: 'No se pudo enviar el correo de prueba. Revisá la configuración SMTP de Gmail.' })
        }
    }

    res.setHeader('Allow', 'GET, POST')
    return res.status(405).json({ error: 'Método no permitido.' })
}
