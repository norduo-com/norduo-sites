import type { Email } from '../mailer'
import { dkk } from '../pay/format'
import {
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
import { longDay, month } from './format'
import type { Seller } from './seller'
import { t } from './text'

/*
 * The emails about a payment still owed, after the approved designs (emails 03 and 04, kept
 * outside this repo): one after each of the three tries, and a final warning before the lock.
 */

export const REMINDER_FROM = 'greidslur@norduo.com'

const DANGER = '#A1332A'
const DANGER_INK = '#8E2A22'
const DANGER_BG = '#F6DAD6'
const WARNING = '#B4600F'

/** The payment owed, as both emails tell of it. */
export interface Owed {
  client: { email: string; contactName: string | null; domain: string | null }
  amountOre: number
  planMonths: number
  periodStart: string
  periodEnd: string
  /** The card the payment was tried on, if one was. */
  card: { brand: string; last4: string } | null
  failedSince: string
  lockOn: string
}

export interface Options {
  /** True unless the money is real: the subject says so. */
  test: boolean
  /** The day of sending, "YYYY-MM-DD". */
  day: string
}

/** "2027-01-01" → "1. janúar". */
const dayMonth = (iso: string) => `${String(Number(iso.slice(8, 10)))}. ${month(iso)}`

/** Marks `{amount}` and `{date}` in an escaped sentence, and `**words**`, as bold ink. */
function bold(sentence: string, values: Record<string, string> = {}) {
  const strong = (text: string) => `<b style="color:${INK};font-weight:700">${text}</b>`
  return escape(sentence)
    .replace(/\*\*(.+?)\*\*/g, (_, text: string) => strong(text))
    .replace(/\{(\w+)\}/g, (whole, name: string) => {
      const value = values[name]
      return value === undefined ? whole : strong(escape(value))
    })
}

const fill = (sentence: string, values: Record<string, string>) =>
  sentence.replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole)

const cardText = (card: Owed['card']) => (card ? `${card.brand} •••• ${card.last4}` : '')

/** "Svona lagar þú þetta": what to do, as three numbered steps. */
function steps(card: Owed['card']) {
  return [
    card ? t('remind.fix.card', { card: cardText(card) }) : t('remind.fix.noCard'),
    t('remind.fix.open'),
    t('remind.fix.retry'),
  ]
}

function stepsBox(list: string[]) {
  const rows = list
    .map(
      (step, i) =>
        `<tr><td width="28" valign="top" style="padding-top:14px">${table(
          `<tr><td width="28" height="28" align="center" bgcolor="${INK}" style="border-radius:999px;background:${INK};font-family:${FONT};font-size:14px;font-weight:700;color:#FFFFFF">${String(i + 1)}</td></tr>`,
          '',
          '28',
        )}</td><td valign="top" style="padding:17px 0 0 14px">${paragraph(bold(step), `font-size:15px;line-height:1.5;color:${INK}`)}</td></tr>`,
    )
    .join('')
  return `<tr><td style="padding-top:24px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;background:${BG};border-radius:20px"><tr><td style="padding:22px">${table(
    `<tr><td colspan="2">${paragraph(escape(t('remind.fix.title')), `font-size:13px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:${MUTED}`)}</td></tr>${rows}`,
  )}</td></tr></table></td></tr>`
}

/** A picture beside a bold line and an explanation: filled for danger, outlined otherwise. */
function callout(icon: 'lock' | 'eye', title: string, detail: string, danger: boolean) {
  const box = danger ? `background:${DANGER_BG}` : `border:1px solid ${LINE}`
  const titleStyle = danger
    ? `font-size:17px;font-weight:700;color:${DANGER_INK}`
    : `font-size:16px;font-weight:700;color:${INK}`
  const detailStyle = `font-size:14px;line-height:1.5;color:${danger ? DANGER_INK : MUTED}`
  return `<tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;${box};border-radius:20px"><tr><td width="48" valign="middle" style="padding:20px 0 20px 22px">${img(icon, 48, 48, '')}</td><td valign="middle" style="padding:20px 22px 20px 16px">${paragraph(escape(title), titleStyle)}${paragraph(escape(detail), detailStyle)}</td></tr></table></td></tr>`
}

/** The button to Áskrift, when we know the site's address to link to. */
const action = (url: string | null, label: string, beside: string) =>
  url ? button(url, 'card', label, paragraph(escape(beside), `font-size:14px;color:${MUTED}`)) : ''

const small = (text: string) =>
  `<tr><td style="padding-top:24px">${paragraph(escape(text), `font-size:14px;line-height:1.6;color:${MUTED}`)}</td></tr>`

interface Words {
  subject: string
  icon: 'alert' | 'clock'
  eyebrow: string
  tone: string
  heading: string
  /** The lead with `{amount}` and the like still in it, and what goes there. */
  lead: [string, Record<string, string>]
  callout: { icon: 'lock' | 'eye'; title: string; detail: string; danger: boolean }
  steps: string[]
  button: string
  beside: string
  note: string | null
}

function email(w: Words, owed: Owed, seller: Seller, { test, day }: Options): Email {
  const url = subscriptionUrl(owed.client.domain)
  const subject = `${test ? t('email.test') : ''}${w.subject}`
  const help = t('email.footer.help', { email: seller.email })
  const line = t('email.footer.line', { year: day.slice(0, 4), website: seller.website })
  const [sentence, values] = w.lead

  const html = emailPage({
    subject,
    icon: w.icon,
    eyebrow: w.eyebrow,
    tone: w.tone,
    heading: w.heading,
    lead: bold(sentence, values),
    body:
      callout(w.callout.icon, w.callout.title, w.callout.detail, w.callout.danger) +
      stepsBox(w.steps) +
      action(url, w.button, w.beside) +
      (w.note ? small(w.note) : ''),
    help,
    line,
  })

  const text = [
    w.heading,
    fill(sentence, values),
    `${w.callout.title}\n${w.callout.detail}`,
    `${t('remind.fix.title')}\n${w.steps.map((s, i) => `${String(i + 1)}. ${s.replaceAll('**', '')}`).join('\n')}`,
    ...(url ? [`${w.button}: ${url}\n${w.beside}`] : []),
    ...(w.note ? [w.note] : []),
    `${t('email.footer.tagline')}\n${help}\n${line}`,
  ].join('\n\n')

  return {
    from: { email: REMINDER_FROM, name: t('email.from') },
    replyTo: seller.email,
    to: owed.client.email,
    subject,
    html,
    text,
    attachments: inlinePictures(html),
  }
}

const siteOf = (owed: Owed) => owed.client.domain ?? t('remind.site')

/** After try `tried` of 3. `next` are the automatic tries still to come. */
export function failedEmail(
  owed: Owed,
  tried: number,
  next: string[],
  seller: Seller,
  options: Options,
): Email {
  const { domain, contactName } = owed.client
  const name = contactName?.trim().split(/\s+/)[0]
  const heading = owed.card
    ? name
      ? t('failed.heading', { name })
      : t('failed.heading.noName')
    : name
      ? t('failed.heading.noCard', { name })
      : t('failed.heading.noCard.noName')
  const [first, second] = next
  const detail = !first
    ? t('failed.lock.none')
    : !second
      ? t('failed.lock.one', { date: dayMonth(first) })
      : t('failed.lock.both', {
          // Two days of one month name it once: "4. og 8. desember".
          first:
            first.slice(0, 7) === second.slice(0, 7)
              ? `${String(Number(first.slice(8, 10)))}.`
              : dayMonth(first),
          second: dayMonth(second),
        })

  return email(
    {
      subject: t('failed.subject', { site: siteOf(owed), date: dayMonth(owed.lockOn) }),
      icon: 'alert',
      eyebrow: t('failed.eyebrow', { n: tried }),
      tone: DANGER,
      heading,
      lead: [
        t(owed.card ? 'failed.lead' : 'failed.lead.noCard', {
          site: domain ? t('email.lead.site', { domain }) : '',
          period: periodPhrase(owed.planMonths, owed.periodStart, owed.periodEnd),
          card: cardText(owed.card),
        }),
        { amount: dkk(owed.amountOre) },
      ],
      callout: {
        icon: 'lock',
        title: t('failed.lock.heading', { date: longDay(owed.lockOn) }),
        detail,
        danger: true,
      },
      steps: steps(owed.card),
      button: t('failed.button'),
      beside: t('failed.button.note'),
      note: t('failed.note'),
    },
    owed,
    seller,
    options,
  )
}

/** What opening the site again takes once it is closed, or null when we can't say. */
export interface Reopening {
  amountOre: number
  /** True when it is the unpaid month and the new one; else the unpaid period alone. */
  monthly: boolean
}

export function warningEmail(
  owed: Owed,
  daysLeft: number,
  reopening: Reopening | null,
  seller: Seller,
  options: Options,
): Email {
  const days = daysLeft === 1 ? t('warning.days.one') : t('warning.days.many', { days: daysLeft })

  return email(
    {
      subject: t('warning.subject', { site: siteOf(owed), days }),
      icon: 'clock',
      eyebrow: t('warning.eyebrow'),
      tone: WARNING,
      heading: t('warning.heading', { days }),
      lead: [
        t(owed.card ? 'warning.lead' : 'warning.lead.noCard', {
          card: cardText(owed.card),
          since: dayMonth(owed.failedSince),
          site: siteOf(owed),
        }),
        { amount: dkk(owed.amountOre), date: longDay(owed.lockOn) },
      ],
      callout: {
        icon: 'eye',
        title: t('warning.visitors.title'),
        detail: t('warning.visitors'),
        danger: false,
      },
      steps: steps(owed.card),
      button: t('warning.button'),
      beside: t('warning.button.note', { date: dayMonth(owed.lockOn) }),
      note:
        reopening &&
        (reopening.monthly
          ? t('warning.reopen.monthly', {
              first: month(owed.periodStart),
              second: month(owed.periodEnd),
              amount: dkk(reopening.amountOre),
            })
          : t('warning.reopen.longer', { amount: dkk(reopening.amountOre) })),
    },
    owed,
    seller,
    options,
  )
}
