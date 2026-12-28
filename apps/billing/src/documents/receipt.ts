import type { Email } from '../mailer'
import { dkk } from '../pay/format'
import { images } from './assets'
import type { InvoiceData } from './data'
import { dkkExact, kronur, longDay, periodText, wholeMonth } from './format'
import type { Seller } from './seller'
import { t } from './text'

/*
 * The receipt, after the approved design (email 01, kept outside this repo): one card at most
 * 600px wide, built of tables with inline styles. Glows and round corners are extras that
 * Outlook drops. Its pictures travel with it, so nothing has to be hosted.
 */

export const RECEIPT_FROM = 'kvittun@norduo.com'

const FONT = "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Arial, sans-serif"
const INK = '#0F4A52'
const MUTED = '#4C7A80'
const LEAD = '#3E6C72'
const ACC = '#1F8075'
const BG = '#F3FAF7'
const LINE = '#DCE9E6'

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${String(c.charCodeAt(0))};`)

/** A table that only lays out. */
const table = (rows: string, style = '', width = '100%') =>
  `<table role="presentation" width="${width}" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;${style}">${rows}</table>`

const img = (cid: string, width: number, height: number, alt: string, style = '') =>
  `<img src="cid:${cid}" width="${String(width)}" height="${String(height)}" alt="${escape(alt)}" style="display:block;border:0;${style}">`

const paragraph = (html: string, style: string) =>
  `<p style="margin:0;font-family:${FONT};${style}">${html}</p>`

export interface Receipt {
  subject: string
  html: string
  text: string
}

interface Words {
  subject: string
  eyebrow: string
  heading: string
  /** The lead, with `{amount}` still in it, so the HTML can set it in bold. */
  lead: string
  amount: string
  rows: [string, string, string?][]
  next: { heading: string; detail: string } | null
  note: string
  help: string
  line: string
}

function nextCharge({ total, otherCard }: NonNullable<InvoiceData['next']>): string {
  if (total === 0) return t('email.next.free')
  const amount = dkk(total)
  return otherCard
    ? t('email.next.amount.card', { amount, card: `${otherCard.brand} •••• ${otherCard.last4}` })
    : t('email.next.amount', { amount })
}

function words(data: InvoiceData, seller: Seller, test: boolean): Words {
  const { domain, contactName } = data.client
  const free = data.total === 0
  const month = data.planMonths === 1 ? wholeMonth(data.periodStart, data.periodEnd) : null
  const period = month
    ? t('email.lead.month', { month })
    : t('email.lead.period', { period: periodText(data.periodStart, data.periodEnd) })
  const firstName = contactName?.trim().split(/\s+/)[0]
  const card = data.card ? `${data.card.brand} •••• ${data.card.last4}` : null

  return {
    subject: `${test ? t('email.test') : ''}${t('email.subject', {
      number: data.number,
      amount: dkk(data.total),
      site: domain ? t('email.subject.site', { domain }) : '',
    })}`,
    eyebrow: t(free ? 'email.eyebrow.free' : 'email.eyebrow.paid'),
    heading: firstName ? t('email.heading', { name: firstName }) : t('email.heading.noName'),
    lead: t(free ? 'email.lead.free' : 'email.lead.paid', {
      site: domain ? t('email.lead.site', { domain }) : '',
      period,
    }),
    amount: dkk(data.total),
    rows: [
      [
        t('email.row.amount'),
        dkkExact(data.total),
        data.iskRate !== null && !free ? `≈ ${kronur(data.total, data.iskRate)}` : undefined,
      ],
      [t('email.row.date'), longDay(data.paidOn)],
      ...(card && !free ? [[t('email.row.card'), card] as [string, string]] : []),
      [t('email.row.number'), data.number],
    ],
    next: data.next && {
      heading: t('email.next.heading', { date: longDay(data.next.date) }),
      detail: nextCharge(data.next),
    },
    note: t(data.planMonths === 1 ? 'email.note.monthly' : 'email.note.longer'),
    help: t('email.footer.help', { email: seller.email }),
    line: t('email.footer.line', {
      year: data.issuedOn.slice(0, 4),
      website: seller.website,
    }),
  }
}

/** Where Vefstjórn's Áskrift is, when we know the site's address. */
const subscriptionUrl = (domain: string | null) =>
  domain ? `https://${domain}/vefstjorn/subscription` : null

/** The same screen, asked to fetch this invoice: the file itself is behind sign-in. */
const downloadUrl = (url: string, number: string) => `${url}?invoice=${number}`

function html(w: Words, url: string | null, number: string) {
  const header = [
    `<tr><td>${img('logo', 107, 34, 'Norduo')}</td></tr>`,
    `<tr><td style="padding-top:34px">${img('check', 80, 80, '', 'margin-left:-10px')}</td></tr>`,
    `<tr><td style="padding-top:12px">${paragraph(escape(w.eyebrow), `font-size:13px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:${ACC}`)}</td></tr>`,
    `<tr><td style="padding-top:12px"><h1 style="margin:0;font-family:${FONT};font-size:44px;line-height:1;font-weight:800;letter-spacing:-1.6px;color:${INK}">${escape(w.heading)}</h1></td></tr>`,
    `<tr><td style="padding-top:12px">${paragraph(
      escape(w.lead).replace(
        '{amount}',
        `<b style="color:${INK};font-weight:700">${escape(w.amount)}</b>`,
      ),
      `font-size:18px;line-height:1.5;color:${LEAD}`,
    )}</td></tr>`,
  ].join('')

  const rows = w.rows
    .map(([label, value, extra], i) => {
      const border = i < w.rows.length - 1 ? `border-bottom:1px solid ${LINE};` : ''
      const cell = `padding:14px 0;${border}font-family:${FONT};font-size:15px`
      const strong = i === 0 ? 'font-weight:700;' : ''
      return `<tr><td style="${cell};color:${MUTED}">${escape(label)}</td><td align="right" style="${cell};${strong}color:${INK}">${escape(value)}${extra ? ` <span style="font-weight:400;color:${MUTED}">${escape(extra)}</span>` : ''}</td></tr>`
    })
    .join('')
  const summary = `<tr><td style="background:${BG};border-radius:20px;padding:6px 22px">${table(rows)}</td></tr>`

  const actions = url
    ? `<tr><td style="padding-top:24px">${table(
        `<tr><td bgcolor="${ACC}" style="border-radius:999px;background:${ACC}"><a href="${escape(downloadUrl(url, number))}" style="display:inline-block;padding:0 26px;font-family:${FONT};font-size:16px;font-weight:600;line-height:50px;color:#FFFFFF;text-decoration:none"><img src="cid:download" width="18" height="18" alt="" style="border:0;vertical-align:-3px;margin-right:8px">${escape(t('email.download'))}</a></td><td style="padding-left:20px"><a href="${escape(url)}" style="font-family:${FONT};font-size:15px;font-weight:600;color:${INK};text-decoration:underline;text-underline-offset:4px">${escape(t('email.open'))}</a></td></tr>`,
        '',
        'auto',
      )}</td></tr>`
    : ''

  const next = w.next
    ? `<tr><td style="padding-top:24px">${table(
        `<tr><td width="48" valign="middle">${img('calendar', 48, 48, '')}</td><td valign="middle" style="padding-left:16px">${paragraph(escape(w.next.heading), `font-size:16px;font-weight:700;color:${INK}`)}${paragraph(escape(w.next.detail), `font-size:14px;line-height:1.5;color:${MUTED}`)}</td></tr>`,
        `border:1px solid ${LINE};border-radius:20px;padding:20px 22px`,
      )}</td></tr>`
    : ''

  const note = `<tr><td style="padding-top:24px">${paragraph(escape(w.note), `font-size:14px;line-height:1.6;color:${MUTED}`)}</td></tr>`

  const footer = [
    `<tr><td>${paragraph(escape(t('email.footer.tagline')), 'font-size:22px;font-weight:800;letter-spacing:-.6px;color:#FFFFFF')}</td></tr>`,
    `<tr><td style="padding-top:8px">${paragraph(escape(w.help), 'font-size:13px;color:#CFE6E2')}</td></tr>`,
    `<tr><td style="padding-top:14px">${paragraph(escape(w.line), 'font-size:12px;color:#9CC4BE')}</td></tr>`,
  ].join('')

  const glows =
    'radial-gradient(ellipse 230px 180px at 82% 40px, rgba(188,220,73,.45), rgba(188,220,73,0) 100%), radial-gradient(ellipse 210px 150px at 55% 90px, rgba(79,190,168,.35), rgba(79,190,168,0) 100%), linear-gradient(180deg, #F3FAF7 0%, #FFFFFF 100%)'
  const footerGlow =
    'radial-gradient(ellipse 160px 110px at 82% 100%, rgba(117,184,59,.55), rgba(117,184,59,0) 100%)'

  const card = table(
    [
      `<tr><td bgcolor="#FFFFFF" style="padding:32px 6.6% 40px;background-color:#FFFFFF;background-image:${glows};border-radius:28px 28px 0 0">${table(header)}</td></tr>`,
      `<tr><td bgcolor="#FFFFFF" style="padding:0 6.6% 36px;background-color:#FFFFFF">${table(summary + actions + next + note)}</td></tr>`,
      `<tr><td bgcolor="${INK}" style="padding:40px 8% 44px;background-color:${INK};background-image:${footerGlow};border-radius:0 0 28px 28px">${table(footer)}</td></tr>`,
    ].join(''),
    'max-width:600px;margin:0 auto;box-shadow:0 18px 50px rgba(15,74,82,.10);border-radius:28px',
  )

  return `<!doctype html>
<html lang="is">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(w.subject)}</title>
</head>
<body style="margin:0;padding:0;background:${BG};color:${INK}">
${table(
  `<tr><td align="center" style="padding:28px 12px 40px"><!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->${card}<!--[if mso]></td></tr></table><![endif]--></td></tr>`,
  `background:${BG}`,
)}
</body>
</html>`
}

function plain(w: Words, url: string | null, number: string) {
  return [
    w.heading,
    w.lead.replace('{amount}', w.amount),
    w.rows
      .map(([label, value, extra]) => `${label}: ${value}${extra ? ` ${extra}` : ''}`)
      .join('\n'),
    ...(url
      ? [`${t('email.download')}: ${downloadUrl(url, number)}`, `${t('email.open')}: ${url}`]
      : []),
    ...(w.next ? [`${w.next.heading}\n${w.next.detail}`] : []),
    w.note,
    `${t('email.footer.tagline')}\n${w.help}\n${w.line}`,
  ].join('\n\n')
}

export function receipt(data: InvoiceData, seller: Seller, { test }: { test: boolean }): Receipt {
  const w = words(data, seller, test)
  const url = subscriptionUrl(data.client.domain)
  return { subject: w.subject, html: html(w, url, data.number), text: plain(w, url, data.number) }
}

const picture = (cid: keyof typeof images) => ({
  content: new Uint8Array(images[cid]),
  filename: `${cid}.png`,
  type: 'image/png',
  disposition: 'inline' as const,
  contentId: cid,
})

export function receiptEmail(
  data: InvoiceData,
  seller: Seller,
  pdf: Uint8Array,
  options: { test: boolean },
): Email {
  const { subject, html, text } = receipt(data, seller, options)
  const used = (Object.keys(images) as (keyof typeof images)[]).filter((cid) =>
    html.includes(`cid:${cid}"`),
  )
  return {
    from: { email: RECEIPT_FROM, name: t('email.from') },
    replyTo: seller.email,
    to: data.client.email,
    subject,
    html,
    text,
    attachments: [
      {
        content: pdf,
        filename: t('email.pdf.name', { number: data.number }),
        type: 'application/pdf',
        disposition: 'attachment',
      },
      ...used.map(picture),
    ],
  }
}
