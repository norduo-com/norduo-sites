import { createHmac } from 'node:crypto'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Env } from '../env'
import { payApp } from '../pay/app'
import { failsOnce, type TestBilling, testBilling, testSeller } from '../test/job'
import { webhookRoutes } from './app'

const secret = 'wsk_fixture_not_a_real_secret'
/** 07:00 in Copenhagen on the day the test clients are due. */
const SEVEN = Date.parse('2027-03-10T06:00:00Z')

let billing: TestBilling

beforeEach(async () => {
  billing = await testBilling()
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(async () => {
  vi.restoreAllMocks()
  await billing.dispose()
})

/** A Worker with the daily job on, unless `vars` says otherwise. */
const env = (vars: Partial<Env> = {}): Env => ({
  DB: billing.d1,
  REVOLUT_WEBHOOK_SECRET: secret,
  DAILY_CHARGE: 'fake',
  SELLER: JSON.stringify(testSeller),
  EMAIL: billing.mailer,
  INVOICES: billing.bucket,
  ...vars,
})

interface Delivery {
  event?: string
  /** Minutes after 07:00 that it arrives. */
  minutes?: number
  vars?: Partial<Env>
  body?: string
  headers?: Record<string, string>
}

async function deliver(
  orderId: string,
  { event = 'ORDER_COMPLETED', minutes = 1, vars, body, headers }: Delivery = {},
) {
  const now = SEVEN + minutes * 60_000
  const app = webhookRoutes({ gateway: () => billing.charges, now: () => new Date(now) })
  const text = body ?? JSON.stringify({ event, order_id: orderId })
  const signature = createHmac('sha256', secret)
    .update(`v1.${String(now)}.${text}`)
    .digest('hex')
  const response = await app.request(
    '/revolut',
    {
      method: 'POST',
      body: text,
      headers: {
        'revolut-request-timestamp': String(now),
        'revolut-signature': `v1=${signature}`,
        ...headers,
      },
    },
    env(vars),
  )
  return response.status
}

const charge = async () =>
  (
    await billing.rows(
      'select status, provider_order_id, payment_method_id, try_started_at, try_id from charges',
    )
  )[0]
const subscription = async () =>
  (await billing.rows('select next_charge_on, failed_since, failed_tries from subscriptions'))[0]
const audited = async () =>
  (await billing.rows<{ action: string }>('select action from audit_log order by id')).map(
    (a) => a.action,
  )
/** What a charge's story ends in, whoever told it. */
const endState = async () => ({
  charge: await billing.rows(
    'select status, payment_method_id, amount_ore from charges order by id',
  ),
  subscription: await subscription(),
  audit: await audited(),
})

const orderId = () => [...billing.charges.orders.keys()][0] ?? ''
/** The provider decides the payment it had not answered. */
const decide = (result: 'paid' | 'refused', payment = 0) => {
  const order = billing.charges.orders.get(orderId())
  if (order?.payments[payment]) order.payments[payment].result = result
}

/** A due client whose payment the provider has not answered. */
async function unanswered(cards = ['card_a']) {
  await billing.client({ cards })
  billing.charges.outcomes.card_a = 'inFlight'
  await billing.run()
}

describe('a request that is not the provider’s', () => {
  it.each([undefined, ''])('is refused with the secret %o', async (REVOLUT_WEBHOOK_SECRET) => {
    await unanswered()
    decide('paid')
    expect(await deliver(orderId(), { vars: { REVOLUT_WEBHOOK_SECRET } })).toBe(503)
    expect(await charge()).toMatchObject({ status: 'pending' })
  })

  it('is refused on the public face too while nothing is configured', async () => {
    const response = await payApp.request(
      '/webhooks/revolut',
      { method: 'POST', body: '{}' },
      { DB: billing.d1 },
    )
    expect(response.status).toBe(503)
  })

  it.each([
    ['another signature', { 'revolut-signature': `v1=${'0'.repeat(64)}` }],
    ['an old timestamp', { 'revolut-request-timestamp': String(SEVEN - 60 * 60_000) }],
  ])('with %s looks nothing up', async (_, headers) => {
    await unanswered()
    decide('paid')
    const asked = vi.spyOn(billing.charges, 'order')
    expect(await deliver(orderId(), { headers })).toBe(401)
    expect(asked).not.toHaveBeenCalled()
    expect(await charge()).toMatchObject({ status: 'pending' })
  })

  it('that is far too long is refused unread', async () => {
    expect(await deliver('', { body: 'x'.repeat(65 * 1024) })).toBe(413)
  })

  it('that is signed but is no event is refused', async () => {
    expect(await deliver('', { body: 'not json' })).toBe(400)
    expect(await deliver('../webhooks')).toBe(400)
  })
})

describe('an event', () => {
  it('for a payment that went through settles the charge', async () => {
    await unanswered()
    decide('paid')
    expect(await deliver(orderId())).toBe(204)

    expect(await charge()).toMatchObject({
      status: 'succeeded',
      payment_method_id: 1,
      provider_order_id: orderId(),
    })
    expect(await subscription()).toMatchObject({ next_charge_on: '2027-04-10' })
    // The invoice and the receipt are the job's.
    await billing.run('2027-03-11')
    expect(billing.mailer.sent).toHaveLength(1)
  })

  it('ends where the job’s own look-up does, repeated and out of order', async () => {
    await unanswered()
    decide('paid')
    await billing.run('2027-03-10', { minutes: 60 })
    const reconciled = await endState()
    await billing.dispose()

    billing = await testBilling()
    await unanswered()
    decide('paid')
    // The newest first, then the older ones, then everything once more.
    const events = ['ORDER_COMPLETED', 'ORDER_PAYMENT_DECLINED', 'ORDER_CANCELLED']
    for (const event of [...events, ...events]) {
      expect(await deliver(orderId(), { event })).toBe(204)
    }
    await billing.run('2027-03-10', { minutes: 60 })

    expect(await endState()).toEqual(reconciled)
    expect(billing.charges.captured()).toHaveLength(1)
    expect(billing.mailer.sent).toHaveLength(1)
  })

  it('that says paid is not believed when the order says otherwise', async () => {
    await unanswered()
    expect(await deliver(orderId())).toBe(204)
    expect(await charge()).toMatchObject({ status: 'pending' })
    expect(billing.charges.orders.get(orderId())?.payments).toHaveLength(1)
  })

  it('for a declined payment takes the next card', async () => {
    await unanswered(['card_a', 'card_b'])
    decide('refused')
    expect(await deliver(orderId(), { event: 'ORDER_PAYMENT_DECLINED' })).toBe(204)
    expect(await deliver(orderId(), { event: 'ORDER_PAYMENT_DECLINED' })).toBe(204)

    expect(billing.charges.captured()).toMatchObject([{ card: 'card_b' }])
    expect(await charge()).toMatchObject({ status: 'succeeded', payment_method_id: 2 })
  })

  it('for the last card declined leaves the charge owed', async () => {
    await unanswered()
    decide('refused')
    expect(await deliver(orderId(), { event: 'ORDER_PAYMENT_DECLINED' })).toBe(204)
    expect(await charge()).toMatchObject({ status: 'failed' })
    expect(await subscription()).toMatchObject({ failed_since: '2027-03-10', failed_tries: 1 })
  })

  it('asks for no money while the daily job is off', async () => {
    await unanswered(['card_a', 'card_b'])
    decide('refused')
    const vars = { DAILY_CHARGE: undefined }
    expect(await deliver(orderId(), { event: 'ORDER_PAYMENT_DECLINED', vars })).toBe(204)
    expect(billing.charges.orders.get(orderId())?.payments).toHaveLength(1)
    expect(await charge()).toMatchObject({ status: 'pending' })
  })

  it('is asked for again while a run holds the charge', async () => {
    await unanswered(['card_a', 'card_b'])
    decide('refused')
    await billing.d1.prepare(`update charges set claimed_until = '2027-03-10T06:20:00.000Z'`).run()
    expect(await deliver(orderId(), { event: 'ORDER_PAYMENT_DECLINED', minutes: 10 })).toBe(409)
    expect(await deliver(orderId(), { event: 'ORDER_PAYMENT_DECLINED', minutes: 30 })).toBe(204)
    expect(billing.charges.captured()).toMatchObject([{ card: 'card_b' }])
  })

  it('is asked for again when the provider can’t be reached', async () => {
    await unanswered()
    decide('paid')
    failsOnce(billing.charges, 'order')
    expect(await deliver(orderId())).toBe(409)
    expect(await deliver(orderId(), { minutes: 11 })).toBe(204)
    expect(await charge()).toMatchObject({ status: 'succeeded' })
  })

  it('for an order of ours that is no charge’s, or with no order, is done with', async () => {
    const check = await billing.charges.createOrder({
      reference: 'check_abc',
      amountOre: 0,
      customerId: null,
    })
    expect(await deliver(check)).toBe(204)
    expect(await deliver('', { body: '{"event":"PAYOUT_COMPLETED","payout_id":"p"}' })).toBe(204)
    expect(await audited()).toEqual([])
  })

  it('for an order of another amount settles nothing', async () => {
    await unanswered()
    decide('paid')
    const order = billing.charges.orders.get(orderId())
    if (order) order.amountOre = 100
    expect(await deliver(orderId())).toBe(204)
    expect(await deliver(orderId())).toBe(204)
    expect(await charge()).toMatchObject({ status: 'pending' })
    expect((await audited()).filter((a) => a === 'charge.amount_differs')).toHaveLength(1)
  })

  it('for a second order that took the money again is written down once', async () => {
    await billing.client()
    await billing.run()
    const second = await billing.charges.createOrder({
      reference: 'ch_1_2027-03-10',
      amountOre: 12_300,
      customerId: null,
    })
    await billing.charges.pay(second, 'card_1')

    expect(await deliver(orderId())).toBe(204)
    expect(await deliver(second)).toBe(204)
    expect(await deliver(second)).toBe(204)
    expect((await audited()).filter((a) => a === 'charge.paid_twice')).toHaveLength(1)
    expect(await charge()).toMatchObject({ status: 'succeeded', provider_order_id: orderId() })
  })
})

/** A failed payment that the card page is trying again, on an order of its own. */
async function cardPageTry({ started }: { started: boolean }) {
  const client = await billing.client({ cards: ['card_a'] })
  billing.charges.outcomes.card_a = 'refused'
  await billing.run()
  const order = await billing.charges.createOrder({
    reference: 'ch_1_2027-03-10',
    amountOre: 12_300,
    customerId: null,
  })
  billing.charges.outcomes.card_new = 'inFlight'
  await billing.charges.pay(order, 'card_new')
  // While the try is on the page it holds the charge; a 'pending' answer hands it over.
  await billing.d1
    .prepare(
      `update charges set status = 'pending', try_started_at = ?, try_id = ?, provider_order_id = ?`,
    )
    .bind(
      started ? '2027-03-10T07:00:00.000Z' : null,
      started ? 'try_1' : null,
      // The page learns the card order's id only when the try ends.
      started ? orderId() : order,
    )
    .run()
  await billing.d1
    .prepare(
      `insert into card_links (id, client_id, user_email, created_at, expires_at)
       values ('link_1', ?, 'admin@example.com', '2027-03-10T06:55:00.000Z',
         '2027-03-10T07:10:00.000Z')`,
    )
    .bind(client)
    .run()
  const settleAtProvider = (result: 'paid' | 'refused') => {
    const payment = billing.charges.orders.get(order)?.payments[0]
    if (payment) payment.result = result
  }
  return { order, settleAtProvider }
}

describe('a payment from the card page', () => {
  it('that the provider had taken over settles the failed payment', async () => {
    const { order, settleAtProvider } = await cardPageTry({ started: false })
    settleAtProvider('paid')
    expect(await deliver(order, { minutes: 65 })).toBe(204)

    expect(await charge()).toMatchObject({ status: 'succeeded', provider_order_id: order })
    expect(await subscription()).toEqual({
      next_charge_on: '2027-04-10',
      failed_since: null,
      failed_tries: 0,
    })
  })

  it('that was refused after all is owed again', async () => {
    const { order, settleAtProvider } = await cardPageTry({ started: false })
    settleAtProvider('refused')
    expect(await deliver(order, { event: 'ORDER_PAYMENT_DECLINED', minutes: 65 })).toBe(204)
    expect(await charge()).toMatchObject({ status: 'failed' })
    expect(await subscription()).toMatchObject({ failed_since: '2027-03-10' })
  })

  it('is left to the page while its link can still finish it', async () => {
    const { order, settleAtProvider } = await cardPageTry({ started: true })
    settleAtProvider('paid')
    // 07:05, five minutes into the try.
    expect(await deliver(order, { minutes: 65 })).toBe(409)
    expect(await charge()).toMatchObject({ status: 'pending' })

    // The page never came back: the next delivery settles it.
    expect(await deliver(order, { minutes: 75 })).toBe(204)
    expect(await charge()).toMatchObject({
      status: 'succeeded',
      provider_order_id: order,
      try_started_at: null,
      try_id: null,
    })
  })

  it('declined on the page leaves the try to try again', async () => {
    const { order, settleAtProvider } = await cardPageTry({ started: true })
    settleAtProvider('refused')
    expect(await deliver(order, { event: 'ORDER_PAYMENT_DECLINED', minutes: 65 })).toBe(204)
    expect(await charge()).toMatchObject({ status: 'pending' })
  })

  it('that went through after the try was given up still settles it', async () => {
    const { order, settleAtProvider } = await cardPageTry({ started: true })
    await billing.d1.prepare(`update charges set status = 'failed', try_started_at = null`).run()
    settleAtProvider('paid')
    expect(await deliver(order, { minutes: 90 })).toBe(204)
    expect(await charge()).toMatchObject({ status: 'succeeded', provider_order_id: order })
  })

  it('moves no next payment of a cancelled subscription', async () => {
    const { order, settleAtProvider } = await cardPageTry({ started: false })
    await billing.d1.prepare(`update subscriptions set cancel_on = '2027-03-10'`).run()
    settleAtProvider('paid')
    expect(await deliver(order, { minutes: 65 })).toBe(204)
    expect(await subscription()).toMatchObject({
      next_charge_on: '2027-03-10',
      failed_since: null,
    })
  })
})
