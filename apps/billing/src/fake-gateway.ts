import { type Context, Hono } from 'hono'

import { sign, unsign } from './card-link'
import type { Env } from './env'
import type { CardGateway, CardOutcome, ProviderReport, SavedCard } from './gateway'
import { fakeWidgetScript } from './pay/fake-widget'

/*
 * A stand-in for Revolut, for local development and tests: it keeps nothing and charges
 * nothing. What a try does depends on the last four digits of the card typed into its fake
 * card field (the list is in the field's hint, `fake.hint`). Its answers are signed with the
 * link secret, so the card page treats them as it will treat Revolut's: asked for, not trusted.
 */

export const FAKE_PATH = '/fake-revolut'

const SESSION_MS = 30 * 60 * 1000

interface Session {
  reference: string
  amountOre: number
  exp: number
}

const isSession = (value: unknown): value is Session =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Session).reference === 'string' &&
  typeof (value as Session).amountOre === 'number' &&
  typeof (value as Session).exp === 'number'

const isReport = (value: unknown): value is ProviderReport =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as ProviderReport).reference === 'string' &&
  typeof (value as ProviderReport).amountOre === 'number' &&
  typeof (value as ProviderReport).result === 'object'

export function fakeGateway(secret: string, check: 'zero' | 'hold'): CardGateway {
  return {
    kind: 'fake',
    check,
    widgetPath: `${FAKE_PATH.slice(1)}/widget.js`,
    origins: [],
    async begin({ reference, amountOre }) {
      const session: Session = { reference, amountOre, exp: Date.now() + SESSION_MS }
      return { session: await sign(secret, session) }
    },
    async outcome(handle) {
      const report = await unsign(secret, handle)
      return isReport(report) ? report : null
    },
    // It keeps no cards, so there is none to delete.
    forget: () => Promise.resolve(),
  }
}

const hex = (bytes: number) =>
  Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')

/** What a card with these last four digits does. Any other card is stored and paid. */
function resultFor(last4: string, amountOre: number, card: SavedCard): CardOutcome {
  const orderId = `fake_order_${hex(6)}`
  switch (last4) {
    case '0002':
      return { status: 'declined', reason: 'declined' }
    case '9995':
      return { status: 'declined', reason: 'insufficientFunds' }
    case '0069':
      return { status: 'declined', reason: 'expired' }
    case '1000':
      return { status: 'pending', orderId }
    case '0341':
      // The provider keeps the card but the payment is refused: only possible if money was asked.
      return amountOre > 0
        ? { status: 'savedUnpaid', card, orderId, reason: 'insufficientFunds' }
        : { status: 'saved', card, orderId }
    default:
      return { status: 'saved', card, orderId }
  }
}

type Field = 'number' | 'expiry' | 'cvc'

/** The first thing wrong with what was typed, as the real card field would draw it. */
function invalidField(number: string, expiry: string, cvc: string, now: Date): Field | null {
  if (!/^\d{16}$/.test(number)) return 'number'
  const match = /^(\d{2})\/(\d{2})$/.exec(expiry)
  const month = Number(match?.[1])
  const year = 2000 + Number(match?.[2])
  const endOfMonth = Date.UTC(year, month, 1)
  if (!match || month < 1 || month > 12 || endOfMonth <= now.getTime()) return 'expiry'
  if (!/^\d{3}$/.test(cvc)) return 'cvc'
  return null
}

const brandOf = (number: string) => (number.startsWith('4') ? 'Visa' : 'Mastercard')

/**
 * The routes the fake provider serves beside the card page: its script and its confirm call.
 * They exist only while `GATEWAY` names the fake.
 */
export function fakeRoutes() {
  const routes = new Hono<{ Bindings: Env }>()

  routes.use('*', async (c, next) => {
    if (!c.env.LINK_SECRET || !c.env.GATEWAY?.startsWith('fake')) return c.text('Not found', 404)
    await next()
  })

  // `?fake=fail` makes the script fail to load, `?fake=slow` makes it take a few seconds, so
  // the loading and failed states of the card field can be seen.
  routes.get('/widget.js', async (c) => {
    const mode = c.req.query('fake')
    if (mode === 'fail') return c.text('Not found', 404)
    if (mode === 'slow') await new Promise((resolve) => setTimeout(resolve, 3000))
    return c.body(fakeWidgetScript, 200, {
      'content-type': 'text/javascript; charset=utf-8',
      'cache-control': 'no-store',
    })
  })

  routes.post('/confirm', async (c) => {
    const body: Record<string, unknown> = await c.req
      .json<Record<string, unknown>>()
      .catch(() => ({}))
    const text = (key: string) => (typeof body[key] === 'string' ? body[key] : '')
    const secret = c.env.LINK_SECRET ?? ''
    const session = await unsign(secret, text('session'))
    if (!isSession(session) || session.exp < Date.now()) return c.json({ status: 'error' }, 400)

    const number = text('number').replaceAll(' ', '')
    const expiry = text('expiry')
    const wrong = invalidField(number, expiry, text('cvc'), new Date())
    if (wrong) return c.json({ status: 'invalid', field: wrong })

    const last4 = number.slice(-4)
    // A card that needs its bank's confirmation asks for it once, then a choice is sent back.
    if (last4 === '3220') {
      if (body.bank === undefined) return c.json({ status: 'challenge' })
      if (body.bank !== 'approve') return finish(c, session, { status: 'cancelled' })
    }
    // The answer never reaches the browser, as when a connection drops after the card is sent.
    if (last4 === '0119') return c.json({ status: 'error' }, 503)

    // The same card is the same saved card, as at a real provider that knows a card it has seen.
    const seen = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(`${secret}:${number}`),
    )
    const card: SavedCard = {
      providerId: `fake_pm_${Array.from(new Uint8Array(seen).slice(0, 6), (b) => b.toString(16).padStart(2, '0')).join('')}`,
      brand: brandOf(number),
      last4,
      expMonth: Number(expiry.slice(0, 2)),
      expYear: 2000 + Number(expiry.slice(3)),
    }
    return finish(c, session, resultFor(last4, session.amountOre, card))
  })

  const finish = async (c: Context<{ Bindings: Env }>, session: Session, result: CardOutcome) => {
    const report: ProviderReport = {
      reference: session.reference,
      amountOre: session.amountOre,
      result,
    }
    return c.json({ status: 'done', handle: await sign(c.env.LINK_SECRET ?? '', report) })
  }

  return routes
}
