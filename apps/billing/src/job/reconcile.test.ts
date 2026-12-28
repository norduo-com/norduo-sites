import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { type TestBilling, testBilling } from '../test/job'

let billing: TestBilling

beforeEach(async () => {
  billing = await testBilling()
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(async () => {
  vi.restoreAllMocks()
  await billing.dispose()
})

const charge = async () =>
  (await billing.rows('select status, provider_order_id, try_started_at from charges'))[0]

/**
 * A failing subscription with a charge left pending since `createdAt`, and one payment of it at
 * the provider. `told` is whether we have the order's id; `tryStartedAt` whether a card page try
 * still holds it.
 */
async function left(
  result: 'paid' | 'inFlight' | 'refused',
  {
    createdAt = '2027-03-07T06:00:00.000Z',
    told = true,
    tryStartedAt = null as string | null,
  } = {},
) {
  const client = await billing.client({ nextChargeOn: '2027-03-07' })
  await billing.d1
    .prepare(`update subscriptions set failed_since = '2027-03-07', failed_tries = 1`)
    .run()
  const order = await billing.charges.createOrder({
    reference: 'ch_left',
    amountOre: 12_300,
    customerId: null,
  })
  billing.charges.outcomes.card_page = result
  await billing.charges.pay(order, 'card_page')
  await billing.d1
    .prepare(
      `insert into charges (id, client_id, period_start, period_end, plan_months, amount_ore,
         lines, status, provider_order_id, try_started_at, created_at)
       values ('ch_left', ?, '2027-03-07', '2027-04-07', 1, 12300, '[]', 'pending', ?, ?, ?)`,
    )
    .bind(client, told ? order : null, tryStartedAt, createdAt)
    .run()
  return order
}

describe('the reconcile step', () => {
  it('settles a payment that went through, and invoices it in the same run', async () => {
    const order = await left('paid')
    expect(await billing.run()).toMatchObject({ paid: 1, invoiced: 1, emailed: 1, errors: 0 })
    expect(await charge()).toMatchObject({ status: 'succeeded', provider_order_id: order })

    await billing.run('2027-03-11')
    expect(billing.mailer.sent).toHaveLength(1)
  })

  it('leaves a charge that has not been pending an hour', async () => {
    await left('paid', { createdAt: '2027-03-10T05:30:00.000Z' })
    expect(await billing.run()).toMatchObject({ paid: 0 })
    expect(await billing.run('2027-03-10', { minutes: 40 })).toMatchObject({ paid: 1 })
  })

  it('owes again a payment the provider refused', async () => {
    await left('refused')
    expect(await billing.run()).toMatchObject({ errors: 0 })
    expect(await charge()).toMatchObject({ status: 'failed' })
  })

  // Nothing makes such a charge today. Left set, a later try on the card page would be taken for
  // a retry of the job's, and paid twice.
  it('leaves no retry behind on a charge it gives up as refused', async () => {
    await left('refused')
    await billing.d1
      .prepare(`update charges set retry = '{"try":2,"at":"2027-03-10T06:00:00.000Z"}'`)
      .run()
    await billing.run()
    expect(await billing.rows('select status, retry from charges')).toEqual([
      { status: 'failed', retry: null },
    ])
  })

  it('leaves a charge that got another order while the old one was looked up', async () => {
    await left('refused')
    const lookUp = billing.charges.order.bind(billing.charges)
    vi.spyOn(billing.charges, 'order').mockImplementation(async (id) => {
      const state = await lookUp(id)
      await billing.d1.prepare(`update charges set provider_order_id = 'ord_newer'`).run()
      return state
    })
    await billing.run()
    expect(await charge()).toMatchObject({ status: 'pending', provider_order_id: 'ord_newer' })
    expect(await billing.rows(`select 1 from audit_log where action = 'charge.failed'`)).toEqual([])
  })

  it('waits for a payment still being decided, and says so after two days', async () => {
    await left('inFlight', { createdAt: '2027-03-09T06:00:00.000Z' })
    expect(await billing.run()).toMatchObject({ waiting: 1, errors: 0 })
    expect(await billing.run('2027-03-12')).toMatchObject({ waiting: 1, errors: 1 })
    expect(await charge()).toMatchObject({ status: 'pending' })
  })

  it('counts a card page try’s two days from when it began, not the charge’s age', async () => {
    // The charge is three days old, the try on it one.
    await left('inFlight', { told: false, tryStartedAt: '2027-03-09T06:00:00.000Z' })
    expect(await billing.run()).toMatchObject({ waiting: 1, errors: 0 })
    expect(await billing.run('2027-03-12')).toMatchObject({ waiting: 1, errors: 1 })
  })

  it('counts them from the order for a payment the card page handed over', async () => {
    // Handing it over clears the try's start: the order made for the try dates it.
    const order = await left('inFlight')
    const made = billing.charges.orders.get(order)
    if (made) made.createdAt = '2027-03-09T06:00:00.000Z'
    expect(await billing.run()).toMatchObject({ waiting: 1, errors: 0 })
    expect(await billing.run('2027-03-12')).toMatchObject({ waiting: 1, errors: 1 })
  })

  it('finds by our reference the payment of a try that never came back', async () => {
    const order = await left('paid', { told: false, tryStartedAt: '2027-03-09T12:00:00.000Z' })
    expect(await billing.run()).toMatchObject({ paid: 1, invoiced: 1 })
    expect(await charge()).toMatchObject({
      status: 'succeeded',
      provider_order_id: order,
      try_started_at: null,
    })
  })

  it('frees a try that never came back and took nothing', async () => {
    await left('refused', { told: false, tryStartedAt: '2027-03-09T12:00:00.000Z' })
    expect(await billing.run()).toMatchObject({ errors: 0 })
    expect(await charge()).toMatchObject({ status: 'failed', try_started_at: null })
  })

  it('writes and asks for nothing in a dry run', async () => {
    await left('paid')
    const asked = vi.spyOn(billing.charges, 'order')
    await billing.run('2027-03-10', { dry: true })
    expect(asked).not.toHaveBeenCalled()
    expect(await charge()).toMatchObject({ status: 'pending' })
  })
})
