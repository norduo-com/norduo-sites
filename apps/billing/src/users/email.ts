/* The invite email, and sending it. */
import type { UserRole } from '@norduo/cms/subscription'

import is from '../locales/is.json'

const FROM = 'vefstjorn@norduo.com'
const SEND_TIMEOUT_MS = 10_000
/** The band when a client has no colour of its own. */
const NEUTRAL = '#334155'

export interface InviteMail {
  to: string
  name: string | null
  role: UserRole
  /** The link to the invite page, on the site's own address. */
  link: string
  /** ISO 8601. */
  expiresAt: string
  days: number
  site: { url: string; name: string | null; brandColor: string | null; logoUrl: string | null }
}

const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] ?? '')

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${String(c.charCodeAt(0))};`)

/** Iceland is on UTC all year, so the UTC day is the reader's. */
function until(expiresAt: string, days: number) {
  const date = new Date(expiresAt)
  return fill(is.invite.until, {
    days: String(days),
    weekday: is.invite.weekdaysUntil[date.getUTCDay()] ?? '',
    day: String(date.getUTCDate()),
    month: is.invite.months[date.getUTCMonth()] ?? '',
  })
}

export function inviteMessage(mail: InviteMail) {
  const t = is.invite
  const domain = new URL(mail.site.url).host
  const siteName = mail.site.name ?? domain
  const color = /^#[0-9a-f]{6}$/i.test(mail.site.brandColor ?? '') ? mail.site.brandColor : NEUTRAL
  const first = mail.name?.trim().split(/\s+/)[0]
  const greeting = first ? fill(t.greetingName, { name: first }) : t.greeting
  const words = { inviter: t.inviter, domain, role: t.roles[mail.role] }
  const body = fill(t.body, words)
  const bodyHtml = fill(escape(t.body), {
    inviter: escape(words.inviter),
    domain: escape(domain),
    role: `<strong>${escape(words.role)}</strong>`,
  })
  const validity = until(mail.expiresAt, mail.days)
  const link = escape(mail.link)

  const band = mail.site.logoUrl
    ? `<img src="${escape(mail.site.logoUrl)}" alt="${escape(siteName)}" height="22" style="display:block;height:22px;border:0;color:#ffffff;font-size:20px;font-weight:600">`
    : `<span style="display:block;color:#ffffff;font-size:20px;font-weight:600;line-height:22px;letter-spacing:.08em;text-transform:uppercase">${escape(siteName)}</span>`
  const p = (content: string, style = '') => `<p style="margin:0 0 18px;${style}">${content}</p>`

  const html = `<!doctype html>
<html lang="is">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f5f1">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f1"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e3e6e1;border-radius:18px;overflow:hidden;font-family:Inter,'Avenir Next','Segoe UI',system-ui,sans-serif;color:#14181a;text-align:left">
<tr><td bgcolor="${color ?? NEUTRAL}" style="padding:28px 36px;background:${color ?? NEUTRAL}">${band}</td></tr>
<tr><td style="padding:32px 36px 36px;font-size:16px;line-height:1.6">
${p(escape(greeting), 'font-size:24px;line-height:1.3')}
${p(bodyHtml)}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 18px"><tr><td bgcolor="#14181a" style="border-radius:14px"><a href="${link}" style="display:inline-block;padding:0 26px;font-size:16px;font-weight:500;line-height:52px;color:#ffffff;text-decoration:none">${escape(t.button)}</a></td></tr></table>
${p(escape(validity), 'font-size:14px;color:#4f5652')}
${p(`${escape(t.copy)}<br><a href="${link}" style="color:${color ?? NEUTRAL};word-break:break-all">${link}</a>`, 'padding:14px 16px;border-radius:12px;background:#f4f5f1;font-size:13px;color:#4f5652')}
<p style="margin:0;padding-top:18px;border-top:1px solid #e3e6e1;font-size:13px;color:#4f5652">${escape(t.footnote)}</p>
</td></tr>
</table>
</td></tr></table>
</body>
</html>`

  return {
    from: { email: FROM, name: fill(t.from, { site: siteName }) },
    to: mail.to,
    subject: fill(t.subject, words),
    html,
    text: [greeting, body, `${t.button}: ${mail.link}`, validity, t.footnote].join('\n\n'),
  }
}

/**
 * Gives up on a send after `SEND_TIMEOUT_MS`. The `send_email` binding takes no signal, so the
 * send itself can't be cancelled.
 */
export function send(binding: SendEmail, message: ReturnType<typeof inviteMessage>) {
  const signal = AbortSignal.timeout(SEND_TIMEOUT_MS)
  return new Promise<void>((resolve, reject) => {
    signal.addEventListener('abort', () => {
      reject(Object.assign(new Error('Email send timed out'), { code: 'E_SEND_TIMEOUT' }))
    })
    binding.send(message).then(() => {
      resolve()
    }, reject)
  })
}
