const DEFAULT_APP_URL = 'https://planner-presupuest-app.vercel.app'

export function sanitizeHeaderText(value = '', maxLen = 60) {
    return String(value)
        .replace(/[\r\n\t]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, maxLen)
}

export function escapeHtml(value = '') {
    return String(value)
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
        .replaceAll("'", '&#39;')
}

export function formatArs(amount) {
    const num = Number(amount || 0)
    if (!Number.isFinite(num)) return '$0'
    const hasCents = Math.abs(Math.round(num * 100) % 100) > 0
    return new Intl.NumberFormat('es-AR', {
        style: 'currency',
        currency: 'ARS',
        minimumFractionDigits: hasCents ? 2 : 0,
        maximumFractionDigits: hasCents ? 2 : 0,
    }).format(num)
}

export function formatDueDate(isoDate = '') {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(isoDate))
    if (!match) return String(isoDate)
    return `${match[3]}/${match[2]}/${match[1]}`
}

export function safeAppUrl(value) {
    if (typeof value === 'string' && (value.startsWith('https://') || value.startsWith('http://localhost'))) {
        return value.replace(/\/+$/, '')
    }
    return DEFAULT_APP_URL
}

export function groupNotificationsByUser(rows = []) {
    const map = new Map()
    for (const row of rows) {
        if (!row?.user_id || !row?.email) continue
        if (!map.has(row.user_id)) {
            map.set(row.user_id, {
                user_id: row.user_id,
                email: row.email,
                display_name: row.display_name || 'Hola',
                items: [],
            })
        }
        map.get(row.user_id).items.push(row)
    }
    return [...map.values()]
}

export function buildDueReminderEmail({ displayName = 'Hola', items = [], appUrl = DEFAULT_APP_URL }) {
    const url = safeAppUrl(appUrl)
    const count = items.length
    const total = items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0)
    const greeting = displayName && displayName !== 'Hola' ? `Hola ${displayName},` : 'Hola,'
    const safeService = sanitizeHeaderText(items[0].service || 'Vencimiento', 60) || 'Vencimiento'
    const subject = count === 1
        ? `PresupuestApp: tenés 1 vencimiento próximo (${safeService})`
        : `PresupuestApp: tenés ${count} vencimientos próximos`

    const textLines = [
        greeting,
        '',
        count === 1
            ? 'Este es tu recordatorio diario de un vencimiento pendiente:'
            : `Este es tu recordatorio diario de ${count} vencimientos pendientes:`,
        '',
        ...items.map(item => {
            const label = [item.service, item.card, item.sequence].filter(Boolean).join(' · ')
            const space = item.space_kind === 'family' ? 'Espacio familiar' : 'Personal'
            return `- ${formatDueDate(item.due_date)} · ${label} (${space}) — ${formatArs(item.amount)}`
        }),
        '',
        `Total pendiente: ${formatArs(total)}`,
        '',
        `Abrí PresupuestApp para registrar tus pagos: ${url}`,
        '',
        'Podés cambiar o desactivar estos correos desde la campana de avisos en la app.',
    ]

    const htmlRows = items.map(item => {
        const label = [item.service, item.card, item.sequence].filter(Boolean).join(' · ')
        const space = item.space_kind === 'family' ? 'Familiar' : 'Personal'
        return `
          <tr>
            <td style="padding:10px 12px;border-bottom:1px solid #e4eaee;color:#162432;font-size:14px;white-space:nowrap;">${escapeHtml(formatDueDate(item.due_date))}</td>
            <td style="padding:10px 12px;border-bottom:1px solid #e4eaee;color:#162432;font-size:14px;">
              <strong>${escapeHtml(label)}</strong>
              <div style="font-size:12px;color:#617182;margin-top:2px;">${escapeHtml(space)}</div>
            </td>
            <td style="padding:10px 12px;border-bottom:1px solid #e4eaee;color:#162432;font-size:14px;font-weight:700;text-align:right;white-space:nowrap;">${escapeHtml(formatArs(item.amount))}</td>
          </tr>`
    }).join('')

    const html = `<!doctype html>
<html lang="es">
  <body style="margin:0;padding:24px;background:#f5f7f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#162432;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e4eaee;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="background:#137e70;padding:20px 24px;color:#ffffff;">
          <div style="font-size:18px;font-weight:800;letter-spacing:-0.4px;">PresupuestApp</div>
          <div style="font-size:13px;color:#def5ed;margin-top:4px;">Recordatorio de vencimientos</div>
        </td>
      </tr>
      <tr>
        <td style="padding:24px;">
          <p style="margin:0 0 12px;font-size:15px;">${escapeHtml(greeting)}</p>
          <p style="margin:0 0 16px;font-size:14px;color:#617182;line-height:1.5;">
            ${count === 1 ? 'Tenés un vencimiento pendiente próximo:' : `Tenés ${count} vencimientos pendientes próximos:`}
          </p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border:1px solid #e4eaee;border-radius:10px;overflow:hidden;">
            ${htmlRows}
            <tr>
              <td colspan="2" style="padding:12px;background:#f5f7f9;font-size:13px;font-weight:700;color:#617182;">Total pendiente</td>
              <td style="padding:12px;background:#f5f7f9;font-size:15px;font-weight:800;color:#087965;text-align:right;white-space:nowrap;">${escapeHtml(formatArs(total))}</td>
            </tr>
          </table>
          <div style="margin-top:22px;">
            <a href="${escapeHtml(url)}" style="display:inline-block;background:#087965;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 18px;border-radius:10px;">Abrir PresupuestApp</a>
          </div>
          <p style="margin:20px 0 0;font-size:12px;color:#617182;line-height:1.45;">
            Podés ajustar cuántos días antes recibir estos avisos o desactivarlos desde la campana de vencimientos en la aplicación.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`

    return { subject, text: textLines.join('\n'), html }
}

export function buildTestReminderEmail({ displayName = 'Hola', appUrl = DEFAULT_APP_URL }) {
    const url = safeAppUrl(appUrl)
    const greeting = displayName && displayName !== 'Hola' ? `Hola ${displayName},` : 'Hola,'
    const subject = 'PresupuestApp: correo de prueba de vencimientos'
    const text = [
        greeting,
        '',
        'Los avisos por correo de PresupuestApp están funcionando correctamente.',
        'Cuando tengas vencimientos pendientes dentro del plazo elegido, te enviaremos un resumen diario a las 9:00 h.',
        '',
        `Abrir PresupuestApp: ${url}`,
    ].join('\n')

    const html = `<!doctype html>
<html lang="es">
  <body style="margin:0;padding:24px;background:#f5f7f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#162432;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e4eaee;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="background:#137e70;padding:20px 24px;color:#ffffff;">
          <div style="font-size:18px;font-weight:800;letter-spacing:-0.4px;">PresupuestApp</div>
          <div style="font-size:13px;color:#def5ed;margin-top:4px;">Correo de prueba</div>
        </td>
      </tr>
      <tr>
        <td style="padding:24px;">
          <p style="margin:0 0 12px;font-size:15px;">${escapeHtml(greeting)}</p>
          <p style="margin:0 0 18px;font-size:14px;color:#617182;line-height:1.5;">
            Los avisos por correo de <strong>PresupuestApp</strong> están funcionando correctamente. Cuando tengas vencimientos pendientes dentro del plazo que elegiste, vas a recibir un resumen diario a las 9:00 h.
          </p>
          <a href="${escapeHtml(url)}" style="display:inline-block;background:#087965;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 18px;border-radius:10px;">Abrir PresupuestApp</a>
        </td>
      </tr>
    </table>
  </body>
</html>`

    return { subject, text, html }
}
