import type { AmountLine } from '@norduo/cms/subscription'
import { html, raw } from 'hono/html'
import type { HtmlEscapedString } from 'hono/utils/html'

import type { Done, Due } from '../card'
import type { Terms } from '../terms'
import { payScript } from './client'
import { day, dkk, isk } from './format'
import { payStyles } from './styles'
import { t, textFor, type TextKey } from './text'

type Html = HtmlEscapedString | Promise<HtmlEscapedString>

interface LayoutInput {
  title: string
  body: Html
  nonce: string
  /** The fake provider is in use: the page says that nothing on it is real. */
  sandbox: boolean
  /** The address shown in the pill, when the page knows its own. */
  host?: string
  /** Where the browser goes by itself, and after how many seconds. */
  refresh?: { url: string; seconds: number }
  wide?: boolean
  script?: Html
  /** Path from this page to the card page's root: "./" or "../", so links work behind a prefix. */
  root: string
}

const lockIcon = raw(
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4.5" y="10.5" width="15" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg>',
)

/** Every page: header, one centred box and the footer. */
export function layout(input: LayoutInput): Html {
  return html`<!doctype html>
    <html lang="is">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        ${
          input.refresh
            ? html`<meta
                http-equiv="refresh"
                content="${input.refresh.seconds};url=${input.refresh.url}"
              />`
            : ''
        }
        <title>${input.title}</title>
        <style nonce="${input.nonce}">
          ${raw(payStyles)}
        </style>
      </head>
      <body>
        <div class="p">
          <div class="glow" aria-hidden="true"></div>
          ${input.sandbox ? html`<p class="sandbox">${t('sandbox')}</p>` : ''}
          <header>
            <span class="logo">Norduo</span>
            <span class="secure">
              ${lockIcon} ${t('head.secure')}
              ${input.host ? html`<span class="url">${input.host}</span>` : ''}
            </span>
          </header>
          <main>
            <div class="box${input.wide ? ' wide' : ''}">${input.body}</div>
          </main>
          <footer>
            <a href="${input.root}skilmalar">${t('foot.terms')}</a>
            <a href="mailto:${t('foot.contact')}">${t('foot.contact')}</a>
          </footer>
        </div>
        ${input.script ?? ''}
      </body>
    </html>`
}

/** A box with a ring, a heading, some lines and buttons: every page but the form. */
function message(input: {
  tone: 'ok' | 'red' | 'warn'
  icon: string
  heading: string
  lines: (string | Html)[]
  buttons?: Html
  role?: 'alert' | 'status'
}): Html {
  return html`<div class="done" role="${input.role ?? (input.tone === 'ok' ? 'status' : 'alert')}">
    <span class="${input.tone === 'ok' ? '' : input.tone} ring" aria-hidden="true"
      >${input.icon}</span
    >
    <h1>${input.heading}</h1>
    ${input.lines.map((line) => html`<p>${line}</p>`)} ${input.buttons ?? ''}
  </div>`
}

const backButton = (url: string, label: TextKey, secondary = false): Html =>
  html`<a class="btn${secondary ? ' sec' : ''}" href="${url}">${t(label)}</a>`

export type LinkProblem = 'expired' | 'invalid' | 'used' | 'expiredForm' | 'unavailable'

/** The page for a link that can't be used. `returnTo` is known only when the link was signed. */
export function linkProblemBody(problem: LinkProblem, returnTo?: string): Html {
  const back = returnTo ? backButton(returnTo, 'link.toAskrift') : undefined
  switch (problem) {
    case 'expired':
      return message({
        tone: 'red',
        icon: '!',
        heading: t('link.expired.h'),
        lines: [t('link.expired.p1'), t('link.expired.p2')],
        buttons: back,
      })
    case 'expiredForm':
      return message({
        tone: 'red',
        icon: '!',
        heading: t('link.expired.h'),
        lines: [t('link.expired.p2')],
        buttons: back,
      })
    case 'used':
      return message({
        tone: 'red',
        icon: '!',
        heading: t('link.used.h'),
        lines: [t('link.used.p1')],
        buttons: back,
      })
    case 'invalid':
      return message({
        tone: 'red',
        icon: '✕',
        heading: t('link.invalid.h'),
        lines: [t('link.invalid.p1'), t('link.invalid.p2', { contact: t('foot.contact') })],
      })
    case 'unavailable':
      return message({
        tone: 'warn',
        icon: '!',
        heading: t('link.unavailable.h'),
        lines: [t('link.unavailable.p1', { contact: t('foot.contact') })],
        buttons: returnTo ? backButton(returnTo, 'link.toAskrift') : undefined,
      })
  }
}

/** The page for a payment the bank hasn't answered (30 seconds) or a connection that broke. */
export function waitingBody(kind: 'pending' | 'lost', returnTo: string): Html {
  if (kind === 'pending') {
    return message({
      tone: 'warn',
      icon: '…',
      heading: t('done.pending.h'),
      lines: [
        t('done.pending.p1'),
        html`<strong>${t('done.pending.p2')}</strong>`,
        t('done.pending.p3'),
      ],
      buttons: backButton(returnTo, 'link.toVefstjorn'),
    })
  }
  return message({
    tone: 'warn',
    icon: '!',
    heading: t('done.lost.h'),
    lines: [t('done.lost.p1'), t('done.lost.p2')],
    buttons: backButton(returnTo, 'link.toAskrift'),
  })
}

/** The `card=` code Áskrift reads on the way back, for the message it shows. */
export function returnCode(done: Done): string {
  switch (done.kind) {
    case 'paid':
      return 'paid'
    case 'saved':
      return done.role === 'primary' ? 'saved' : 'backup'
    case 'owed':
      return done.locked ? 'owedLocked' : 'owed'
    case 'savedUnpaid':
      return 'unpaid'
    case 'pending':
      return 'pending'
  }
}

/** `returnTo` with the code added, so Áskrift can say what happened. */
export function returnUrl(returnTo: string, code: string): string {
  const url = new URL(returnTo)
  url.searchParams.set('card', code)
  return url.toString()
}

/** What the client sees once the card is saved (or the payment is with the bank). */
export function doneBody(done: Done, back: string): { body: Html; refresh: boolean } {
  const button = backButton(back, 'link.toVefstjorn')
  const redirect = t('done.redirect')
  switch (done.kind) {
    case 'paid': {
      const amount = dkk(done.amountOre)
      const line =
        done.iskRate === null
          ? t('done.paid.p1', { card: done.card, amount })
          : t('done.paid.p1Isk', {
              card: done.card,
              amount,
              approx: isk(done.amountOre, done.iskRate),
            })
      return {
        refresh: true,
        body: message({
          tone: 'ok',
          icon: '✓',
          heading: t('done.paid.h'),
          lines: [line, redirect],
          buttons: button,
        }),
      }
    }
    case 'saved':
      return {
        refresh: true,
        body: message({
          tone: 'ok',
          icon: '✓',
          heading: t('done.saved.h'),
          lines:
            done.role === 'primary'
              ? [t('done.saved.p1', { card: done.card }), t('done.saved.p2'), redirect]
              : [t('done.backup.p1', { card: done.card }), redirect],
          buttons: button,
        }),
      }
    case 'owed': {
      const amount = dkk(done.amountOre)
      return {
        refresh: true,
        body: message({
          tone: 'ok',
          icon: '✓',
          heading: t(done.role === 'primary' ? 'done.owed.hPrimary' : 'done.owed.hBackup'),
          lines: [
            t(done.role === 'primary' ? 'done.owed.primary' : 'done.owed.backup', {
              card: done.card,
            }),
            t(done.locked ? 'done.owed.staysLocked' : 'done.owed.stays', { amount }),
            redirect,
          ],
          buttons: button,
        }),
      }
    }
    case 'savedUnpaid':
      return {
        refresh: false,
        body: message({
          tone: 'red',
          icon: '!',
          heading: t('done.savedUnpaid.h'),
          lines: [
            t('done.savedUnpaid.p1', { card: done.card }),
            t('done.savedUnpaid.p2', { amount: dkk(done.amountOre) }),
          ],
          buttons: button,
        }),
      }
    case 'pending':
      return { refresh: false, body: waitingBody('pending', back) }
  }
}

const lineLabel = (line: AmountLine) =>
  line.kind === 'plan'
    ? t(`line.${String(line.months)}` as TextKey, { date: day(line.from) })
    : line.label

/** "What happens now": the amount owed, or that nothing is taken. */
export function duePanel(due: Due, iskRate: number | null): Html {
  if (due.kind === 'none') {
    const right = {
      next: due.payment
        ? t('due.next', { amount: dkk(due.payment.total), date: day(due.payment.date) })
        : t('due.nothing'),
      paused: t('due.paused'),
      cancelled: t('due.nothing'),
      nothing: t('due.nothing'),
    }[due.then]
    return html`<div class="due zero">
      <div class="row1"><span>${t('due.none')}</span><b>${right}</b></div>
    </div>`
  }
  const { payment } = due
  return html`<div class="due">
    <div class="row1">
      <span>${t(due.reopen ? 'due.reopen' : 'due.owed')}</span><b>${dkk(payment.total)}</b>
    </div>
    ${
      payment.lines.length > 1
        ? payment.lines.map(
            (line) =>
              html`<div class="ln">
                <span>${lineLabel(line)}</span><span>${dkk(line.amount)}</span>
              </div>`,
          )
        : ''
    }
    ${
      iskRate === null
        ? ''
        : html`<span class="isk">${t('due.approx', { amount: isk(payment.total, iskRate) })}</span>`
    }
  </div>`
}

export interface FormInput {
  token: string
  clientName: string
  months: 1 | 6 | 12
  due: Due
  iskRate: number | null
  /** The primary card now on file, if any. */
  primaryCard: string | null
  /** Saving as primary takes the money owed. */
  chargeNow: boolean
  /** Amount already with the bank, in øre. */
  pendingOre: number | null
  check: 'zero' | 'hold'
  widget: string
  termsVersion: string
  returnTo: string
}

/** The card form. */
export function formBody(input: FormInput): { body: Html; script: (nonce: string) => Html } {
  const { due } = input
  const owed = due.kind === 'owed' ? due : null
  const locked = owed?.reopen ?? false
  const saveLabel = t('submit.save')
  const payLabel =
    owed && input.chargeNow ? t('submit.pay', { amount: dkk(owed.payment.total) }) : saveLabel
  const note =
    input.pendingOre !== null
      ? t('note.pending', { amount: dkk(input.pendingOre) })
      : locked
        ? t('note.locked')
        : null
  // The check note shows while saving takes no money, and again if the box is unticked.
  const checkNote =
    input.pendingOre !== null || locked
      ? null
      : t(input.check === 'zero' ? 'note.zero' : 'note.hold')

  const body = html`
    <div><h1>${t(input.primaryCard ? 'title.add' : 'title.first')}</h1></div>
    <div class="who">
      <span class="av" aria-hidden="true">${Array.from(input.clientName).at(0) ?? ''}</span>
      <span>
        <b>${input.clientName}</b>
        <small>${t('who.line', { cycle: t(`cycle.${String(input.months)}` as TextKey) })}</small>
      </span>
    </div>
    ${duePanel(due, input.iskRate)}
    ${note ? html`<div class="note info"><span>${note}</span></div>` : ''}
    ${
      checkNote
        ? html`<div class="note info" id="check-note" ${input.chargeNow ? raw('hidden') : ''}>
            <span>${checkNote}</span>
          </div>`
        : ''
    }
    <form id="card-form" novalidate>
      <div class="rv" id="field-box" aria-busy="true">
        <div class="brand"><span>${t('widget.brand')}</span>${lockIcon}</div>
        <div id="field-mount"></div>
      </div>
      ${
        input.primaryCard
          ? html`<label class="chk">
              <input type="checkbox" id="primary" checked />
              <span>${t('primary.label', { card: input.primaryCard })}</span>
            </label>`
          : ''
      }
      ${
        input.primaryCard && owed
          ? html`<div class="note warn" id="backup-note" hidden>
              <span
                >${t(locked ? 'primary.backupNoteLocked' : 'primary.backupNote', {
                  amount: dkk(owed.payment.total),
                })}</span
              >
            </div>`
          : ''
      }
      <label class="chk" id="consent-row">
        <input type="checkbox" id="agree" />
        <span
          >${t('consent.before', { client: input.clientName })}<a
            class="tl"
            href="skilmalar/${input.termsVersion}"
            target="_blank"
            rel="noopener"
            >${t('consent.link')}</a
          >${t('consent.after')}</span
        >
      </label>
      <p class="err" role="alert" id="form-error" hidden></p>
      <button type="submit" class="btn" id="submit" disabled>
        ${input.chargeNow ? payLabel : saveLabel}
      </button>
    </form>
    <a class="back" href="${input.returnTo}">${t('back')}</a>
  `

  const config = {
    link: input.token,
    widget: input.widget,
    chargeNow: input.chargeNow,
    labels: { save: saveLabel, pay: payLabel },
    widgetLoading: t('widget.loading'),
    widgetFailedTitle: t('widget.failedTitle'),
    widgetFailedBody: t('widget.failedBody'),
    widgetRetry: t('widget.retry'),
    text: { js: textFor('js'), fake: textFor('fake') },
  }
  return {
    body,
    script: (nonce) => html`
      <script type="application/json" id="pay-config">
        ${raw(JSON.stringify(config).replaceAll('<', '\\u003c'))}
      </script>
      <script nonce="${nonce}">
        ${raw(payScript)}
      </script>
    `,
  }
}

/** One page of the terms. */
export function termsBody(terms: Terms): Html {
  return html`<article class="terms">
    <h1>${terms.title}</h1>
    <p class="meta">
      ${t('terms.version', { version: terms.version, date: day(terms.validFrom) })}
    </p>
    ${terms.draft ? html`<div class="note warn"><span>${t('terms.draft')}</span></div>` : ''}
    ${terms.sections.map(
      (section, i) =>
        html`<section>
          <h2>${i + 1}. ${section.heading}</h2>
          <p>${section.body}</p>
        </section>`,
    )}
  </article>`
}
