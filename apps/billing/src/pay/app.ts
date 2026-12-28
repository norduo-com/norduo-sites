import { drizzle } from 'drizzle-orm/d1'
import { type Context, Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'

import {
  chargesNow,
  type Done,
  dueOf,
  finishTry,
  loadContext,
  releaseHold,
  startTry,
} from '../card'
import { checkLink, type LinkCheck, type LinkPayload, sign, unsign } from '../card-link'
import type { Env } from '../env'
import { fakeRoutes } from '../fake-gateway'
import { type CardGateway, gatewayFor } from '../gateway'
import { consentHash, currentTerms, termsFor } from '../terms'
import { webhookRoutes } from '../webhook/app'
import {
  doneBody,
  formBody,
  layout,
  type LinkProblem,
  linkProblemBody,
  returnCode,
  returnUrl,
  termsBody,
  waitingBody,
} from './page'
import { t } from './text'

/*
 * The card page: the one public face of billing (pay.norduo.com). It answers only the paths
 * below (the provider's webhook among them), and none of Áskrift's private routes (`../app.ts`), which only a Worker with a service
 * binding can reach. Every page is made on the server; the one script on the card page is
 * `client.ts`. Links between pages are relative, so the page works behind a prefix in local dev.
 */

type PayContext = Context<{ Bindings: Env; Variables: { nonce: string } }>

/** How long the page that follows a save can be opened again. */
const RESULT_MS = 10 * 60 * 1000

export const payApp = new Hono<{ Bindings: Env; Variables: { nonce: string } }>()

payApp.use('*', async (c, next) => {
  const nonce = crypto.randomUUID()
  c.set('nonce', nonce)
  await next()
  const origins = gatewayFor(c.env)?.origins.join(' ') ?? ''
  c.header('cache-control', 'no-store')
  c.header('x-content-type-options', 'nosniff')
  // The link is in the address: nothing may carry it to another site.
  c.header('referrer-policy', 'no-referrer')
  c.header(
    'content-security-policy',
    [
      "default-src 'none'",
      `script-src 'self' 'nonce-${nonce}' ${origins}`,
      `style-src 'nonce-${nonce}'`,
      `connect-src 'self' ${origins}`,
      `frame-src ${origins || "'none'"}`,
      "img-src 'self' data:",
      "form-action 'self'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
    ].join('; '),
  )
})

payApp.notFound((c) => c.text('Not found', 404))

/** "./" or "../" from the page being served to the card page's root. */
const rootOf = (c: PayContext) => {
  const depth = new URL(c.req.url).pathname.split('/').filter(Boolean).length - 1
  return depth > 0 ? '../'.repeat(depth) : './'
}

async function render(
  c: PayContext,
  status: ContentfulStatusCode,
  input: {
    title?: string
    body: Parameters<typeof layout>[0]['body']
    refresh?: { url: string; seconds: number }
    wide?: boolean
    script?: Parameters<typeof layout>[0]['script']
  },
) {
  const gateway = gatewayFor(c.env)
  const host = c.env.PAY_BASE_URL ? new URL(c.env.PAY_BASE_URL).host : undefined
  return c.html(
    await layout({
      title: input.title ?? t('head.secure'),
      nonce: c.get('nonce'),
      sandbox: gateway?.kind !== 'live',
      host,
      root: rootOf(c),
      ...input,
    }),
    status,
  )
}

const PROBLEM_STATUS: Record<LinkProblem, ContentfulStatusCode> = {
  invalid: 400,
  expired: 410,
  expiredForm: 410,
  used: 410,
  unavailable: 503,
}

const problemPage = (c: PayContext, problem: LinkProblem, returnTo?: string) =>
  render(c, PROBLEM_STATUS[problem], { body: linkProblemBody(problem, returnTo) })

interface Ready {
  gateway: CardGateway
  secret: string
  link: LinkCheck
}

/** The provider and the link behind `token`; null when the page can't work at all. */
async function ready(c: PayContext, token: string): Promise<Ready | null> {
  const gateway = gatewayFor(c.env)
  const secret = c.env.LINK_SECRET
  if (!gateway || !secret) return null
  return { gateway, secret, link: await checkLink(drizzle(c.env.DB), secret, token) }
}

/** The JSON answer for a link that is not `ok`, the same way the page says it. */
function refuse(c: PayContext, link: Exclude<LinkCheck, { status: 'ok' }>) {
  return c.json({ error: link.status }, link.status === 'invalid' ? 400 : 410)
}

payApp.get('/card', async (c) => {
  const state = await ready(c, c.req.query('t') ?? '')
  if (!state) return problemPage(c, 'unavailable')
  const { gateway, link } = state
  if (link.status === 'invalid') return problemPage(c, 'invalid')
  if (link.status !== 'ok') return problemPage(c, link.status, link.payload.returnTo)

  const db = drizzle(c.env.DB)
  const ctx = await loadContext(db, link.payload.clientId)
  if (!ctx) return problemPage(c, 'unavailable', link.payload.returnTo)

  // `?fake=slow` or `?fake=fail` shows the card field loading and failing to load (fake only).
  const fake = gateway.kind === 'fake' ? c.req.query('fake') : undefined
  const widget = fake
    ? `${gateway.widgetPath}?fake=${encodeURIComponent(fake)}`
    : gateway.widgetPath
  const primary = ctx.view.cards.find((card) => card.primary)
  const form = formBody({
    token: c.req.query('t') ?? '',
    clientName: ctx.client.name,
    months: ctx.view.planMonths,
    due: dueOf(ctx),
    iskRate: ctx.view.iskRate,
    primaryCard: primary ? `${primary.brand} •••• ${primary.last4}` : null,
    chargeNow: chargesNow(ctx),
    pendingOre: ctx.pending?.amountOre ?? null,
    check: gateway.check,
    widget,
    termsVersion: currentTerms().version,
    returnTo: link.payload.returnTo,
  })
  return render(c, 200, { body: form.body, script: form.script(c.get('nonce')) })
})

/** The JSON the page script sends: `t`, `handle`, `consent`, `primary`. Nothing in it is trusted. */
async function readBody(c: PayContext): Promise<Record<string, unknown>> {
  const body: unknown = await c.req.json().catch(() => null)
  return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {}
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

payApp.post('/card/start', async (c) => {
  const body = await readBody(c)
  const state = await ready(c, text(body.t))
  if (!state) return c.json({ error: 'unavailable' }, 503)
  const { gateway, link } = state
  if (link.status !== 'ok') return refuse(c, link)
  if (body.consent !== true) return c.json({ error: 'consent' }, 400)

  // What the page showed is part of the try: without it the try is refused.
  if (typeof body.paying !== 'boolean') return c.json({ error: 'changed' }, 409)

  const db = drizzle(c.env.DB)
  const ctx = await loadContext(db, link.payload.clientId)
  if (!ctx) return c.json({ error: 'unavailable' }, 409)
  const started = await startTry(
    db,
    gateway,
    ctx,
    link.payload,
    { primary: body.primary !== false },
    { paying: body.paying },
  )
  if (started.status === 'changed') return c.json({ error: 'changed' }, 409)
  if (started.status !== 'started') return c.json({ error: 'unavailable' }, 409)
  return c.json({ session: started.session, charging: started.charging, hold: started.hold })
})

/**
 * The card field turned the card down before sending it: the try's hold on the debt goes back.
 * Only the try that took the hold knows its `hold`; with another or none, nothing is freed.
 */
payApp.post('/card/release', async (c) => {
  const body = await readBody(c)
  const state = await ready(c, text(body.t))
  if (!state) return c.json({ error: 'unavailable' }, 503)
  const { link } = state
  if (link.status !== 'ok') return refuse(c, link)
  const hold = text(body.hold)
  if (hold) await releaseHold(drizzle(c.env.DB), link.payload.clientId, hold)
  return c.json({ status: 'released' })
})

interface ResultToken {
  done: Done
  returnTo: string
  exp: number
}

const isResult = (value: unknown): value is ResultToken =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as ResultToken).done === 'object' &&
  typeof (value as ResultToken).returnTo === 'string' &&
  typeof (value as ResultToken).exp === 'number'

const REASON_CODE = {
  declined: 'declined',
  insufficientFunds: 'funds',
  expired: 'expired',
  cancelled: 'cancelled',
} as const

payApp.post('/card/complete', async (c) => {
  const body = await readBody(c)
  const state = await ready(c, text(body.t))
  if (!state) return c.json({ error: 'unavailable' }, 503)
  const { gateway, secret, link } = state
  if (link.status !== 'ok') return refuse(c, link)
  if (body.consent !== true) return c.json({ error: 'consent' }, 400)

  const report = await gateway.outcome(text(body.handle))
  if (!report) return c.json({ status: 'refused' }, 400)

  const db = drizzle(c.env.DB)
  const ctx = await loadContext(db, link.payload.clientId)
  if (!ctx) return c.json({ status: 'refused' }, 409)

  const terms = currentTerms()
  const consentText = [
    t('consent.before', { client: ctx.client.name }),
    t('consent.link'),
    t('consent.after'),
  ].join('')
  const finished = await finishTry(
    db,
    ctx,
    link.payload,
    report,
    { primary: body.primary !== false },
    {
      termsVersion: terms.version,
      textHash: await consentHash(consentText, terms),
      userEmail: link.payload.email,
      ip: c.req.header('cf-connecting-ip') ?? null,
    },
  )

  if (finished.status === 'retry') {
    return c.json({ status: 'retry', reason: REASON_CODE[finished.reason] })
  }
  if (finished.status === 'refused') return c.json({ status: 'refused' }, 409)

  const result: ResultToken = {
    done: finished.done,
    returnTo: link.payload.returnTo,
    exp: Date.now() + RESULT_MS,
  }
  return c.json({ status: 'done', next: `card/done?r=${await sign(secret, result)}` })
})

payApp.get('/card/done', async (c) => {
  const secret = c.env.LINK_SECRET
  const value = secret ? await unsign(secret, c.req.query('r') ?? '') : null
  if (!isResult(value)) return problemPage(c, 'invalid')
  if (value.exp < Date.now()) return problemPage(c, 'expired', value.returnTo)
  const back = returnUrl(value.returnTo, returnCode(value.done))
  const { body, refresh } = doneBody(value.done, back)
  return render(c, 200, { body, refresh: refresh ? { url: back, seconds: 6 } : undefined })
})

/** The two pages a script sends the browser to when it can't tell how a try ended. */
for (const kind of ['pending', 'lost'] as const) {
  payApp.get(`/card/${kind}`, async (c) => {
    const state = await ready(c, c.req.query('t') ?? '')
    if (!state) return problemPage(c, 'unavailable')
    // Any signed link names its way back, even one that has since run out.
    if (state.link.status === 'invalid') return problemPage(c, 'invalid')
    const { returnTo } = state.link.payload
    const back: LinkPayload['returnTo'] =
      kind === 'pending' ? returnUrl(returnTo, 'pending') : returnTo
    return render(c, 200, { body: waitingBody(kind, back) })
  })
}

/** The current terms, or the version in the address. Every version stays readable. */
const termsPage = (c: PayContext, version: string | undefined) => {
  const terms = version === undefined ? currentTerms() : termsFor(version)
  if (!terms) return c.text('Not found', 404)
  return render(c, 200, { body: termsBody(terms), wide: true })
}
payApp.get('/skilmalar', (c) => termsPage(c, undefined))
payApp.get('/skilmalar/:version', (c) => termsPage(c, c.req.param('version')))

payApp.route('/fake-revolut', fakeRoutes())
payApp.route('/webhooks', webhookRoutes())
