import type { Email } from '../mailer'
import { dkk } from '../pay/format'
import type { InvoiceData } from './data'
import {
  ACC,
  BG,
  button,
  emailPage,
  escape,
  FONT,
  img,
  INK,
  inlinePictures,
  LINE,
  MUTED,
  paragraph,
  periodPhrase,
  subscriptionUrl,
  table,
} from './email'
import { dkkExact, kronur, longDay } from './format'
import type { Seller } from './seller'
import { t } from './text'

/* The receipt, after the approved design (email 01, kept outside this repo). */

export const RECEIPT_FROM = 'kvittun@norduo.com'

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
  const period = periodPhrase(data.planMonths, data.periodStart, data.periodEnd)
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

function html(w: Words, url: string | null) {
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
    ? button(
        url,
        'download',
        t('email.download'),
        `<a href="${escape(url)}" style="font-family:${FONT};font-size:15px;font-weight:600;color:${INK};text-decoration:underline;text-underline-offset:4px">${escape(t('email.open'))}</a>`,
      )
    : ''

  const next = w.next
    ? `<tr><td style="padding-top:24px">${table(
        `<tr><td width="48" valign="middle">${img('calendar', 48, 48, '')}</td><td valign="middle" style="padding-left:16px">${paragraph(escape(w.next.heading), `font-size:16px;font-weight:700;color:${INK}`)}${paragraph(escape(w.next.detail), `font-size:14px;line-height:1.5;color:${MUTED}`)}</td></tr>`,
        `border:1px solid ${LINE};border-radius:20px;padding:20px 22px`,
      )}</td></tr>`
    : ''

  const note = `<tr><td style="padding-top:24px">${paragraph(escape(w.note), `font-size:14px;line-height:1.6;color:${MUTED}`)}</td></tr>`

  return emailPage({
    subject: w.subject,
    icon: 'check',
    eyebrow: w.eyebrow,
    tone: ACC,
    heading: w.heading,
    lead: escape(w.lead).replace(
      '{amount}',
      `<b style="color:${INK};font-weight:700">${escape(w.amount)}</b>`,
    ),
    body: summary + actions + next + note,
    help: w.help,
    line: w.line,
  })
}

function plain(w: Words, url: string | null) {
  return [
    w.heading,
    w.lead.replace('{amount}', w.amount),
    w.rows
      .map(([label, value, extra]) => `${label}: ${value}${extra ? ` ${extra}` : ''}`)
      .join('\n'),
    ...(url ? [`${t('email.open')}: ${url}`] : []),
    ...(w.next ? [`${w.next.heading}\n${w.next.detail}`] : []),
    w.note,
    `${t('email.footer.tagline')}\n${w.help}\n${w.line}`,
  ].join('\n\n')
}

export function receipt(data: InvoiceData, seller: Seller, { test }: { test: boolean }): Receipt {
  const w = words(data, seller, test)
  const url = subscriptionUrl(data.client.domain)
  return { subject: w.subject, html: html(w, url), text: plain(w, url) }
}

export function receiptEmail(
  data: InvoiceData,
  seller: Seller,
  pdf: Uint8Array,
  options: { test: boolean },
): Email {
  const { subject, html, text } = receipt(data, seller, options)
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
      ...inlinePictures(html),
    ],
  }
}
