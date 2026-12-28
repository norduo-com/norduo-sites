import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Env } from '../env'
import { failsOnce, slow, type TestBilling, testBilling, testSeller } from '../test/job'
import { scheduledRun } from './daily'

let billing: TestBilling

beforeEach(async () => {
  billing = await testBilling()
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(async () => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  await billing.dispose()
})

const charges = () =>
  billing.rows(
    `select id, status, amount_ore, period_start, period_end, provider_order_id,
       payment_method_id, attempts from charges order by id`,
  )
const invoices = () =>
  billing.rows<{ number: number; charge_id: string; amount_ore: number }>(
    'select number, charge_id, amount_ore, provider_order_id from invoices order by number',
  )
const subscription = async (clientId: number) =>
  (await billing.rows(`select * from subscriptions where client_id = ${String(clientId)}`))[0]
const lastNumber = async () =>
  (await billing.rows('select last_number from invoice_counter'))[0]?.last_number ?? 0
const audited = () => billing.rows<{ action: string }>('select action from audit_log order by id')

/** One client charged once, invoiced once and written to once. */
async function expectChargedOnce() {
  expect(billing.charges.captured()).toHaveLength(1)
  expect(await invoices()).toMatchObject([{ number: 1 }])
  expect(billing.mailer.sent).toHaveLength(1)
  expect(await lastNumber()).toBe(1)
  expect((await audited()).map((a) => a.action)).toEqual(['charge.succeeded', 'invoice.issued'])
}

describe('a due subscription', () => {
  it('is charged, invoiced and sent its receipt', async () => {
    const client = await billing.client({ cards: ['card_a'] })
    const summary = await billing.run()

    expect(summary).toMatchObject({ opened: 1, paid: 1, invoiced: 1, emailed: 1, errors: 0 })
    expect(billing.charges.captured()).toEqual([
      { reference: 'ch_1_2027-03-10', amountOre: 12_300, card: 'card_a' },
    ])
    expect(await charges()).toMatchObject([
      { status: 'succeeded', amount_ore: 12_300, period_end: '2027-04-10' },
    ])
    expect(await subscription(client)).toMatchObject({ next_charge_on: '2027-04-10' })
    // Every column, since the row is written by an `insert … select`.
    expect(await billing.rows('select * from invoices')).toEqual([
      {
        id: 1,
        number: 1,
        client_id: client,
        charge_id: 'ch_1_2027-03-10',
        kind: 'invoice',
        reverses_number: null,
        issued_on: '2027-03-10',
        period_start: '2027-03-10',
        period_end: '2027-04-10',
        amount_ore: 12_300,
        lines: expect.stringContaining('12300') as string,
        provider_order_id: expect.stringContaining('fake_order_') as string,
        isk_rate: 19.5,
        created_at: '2027-03-10T06:00:00.000Z',
      },
    ])
    expect(
      await billing.rows(`select * from audit_log where action = 'invoice.issued'`),
    ).toMatchObject([
      { client_id: client, actor: 'system', created_at: '2027-03-10T06:00:00.000Z' },
    ])
    expect(billing.mailer.sent[0]).toMatchObject({
      to: 'bokhald1@example.com',
      from: { email: 'kvittun@norduo.com' },
    })
    expect(await billing.bucket.head('invoices/2027/0001.pdf')).not.toBeNull()
    expect(billing.mailer.sent[0]?.text).toContain('af sama korti')
    await expectChargedOnce()
  })

  it('is left alone until its day', async () => {
    await billing.client({ nextChargeOn: '2027-03-11' })
    expect(await billing.run()).toMatchObject({ opened: 0 })
    expect(await charges()).toEqual([])
  })

  it('is charged the plan it changed to, at the price in force that day', async () => {
    const client = await billing.client({ monthlyOre: 10_000 })
    // Nothing is due the day before.
    await billing.run('2027-03-09')
    await billing.d1
      .prepare(
        `update subscriptions set pending_plan_months = 12, pending_price_ore = 20000,
           pending_price_from = '2027-03-01' where client_id = ?`,
      )
      .bind(client)
      .run()
    await billing.run()

    const [charge] = await charges()
    expect(charge).toMatchObject({ period_end: '2028-03-10', status: 'succeeded' })
    expect(charge?.amount_ore).toBeLessThan(12 * 20_000)
    expect(Number.isInteger(charge?.amount_ore)).toBe(true)
    expect(await subscription(client)).toMatchObject({
      plan_months: 12,
      pending_plan_months: null,
      monthly_price_ore: 20_000,
      pending_price_ore: null,
    })
  })

  it('pays whole øre when a discount does not divide evenly', async () => {
    const client = await billing.client({ monthlyOre: 10_001 })
    await billing.d1
      .prepare(
        `insert into discounts (client_id, kind, value, label, payments_total, created_at)
         values (?, 'percent', 33, 'Prufuafsláttur', 1, '2027-01-01')`,
      )
      .bind(client)
      .run()
    await billing.run()

    const [invoice] = await invoices()
    expect(Number.isInteger(invoice?.amount_ore)).toBe(true)
    expect(billing.charges.captured()[0]?.amountOre).toBe(invoice?.amount_ore)
    expect(await billing.rows('select payments_used from discounts')).toEqual([
      { payments_used: 1 },
    ])
  })
})

describe('running again', () => {
  it('on the same day does nothing more', async () => {
    await billing.client()
    await billing.run()
    expect(await billing.run('2027-03-10', { minutes: 60 })).toMatchObject({
      opened: 0,
      paid: 0,
      invoiced: 0,
      emailed: 0,
    })
    await expectChargedOnce()
  })

  it('at the same time charges and sends once', async () => {
    await billing.client()
    const both = { outside: { charges: slow(billing.charges) } }
    await Promise.all([billing.run('2027-03-10', both), billing.run('2027-03-10', both)])
    await billing.run('2027-03-10', { minutes: 60 })
    await expectChargedOnce()
  })

  it('records a payment once when a run outlives its claim', async () => {
    await billing.client()
    failsOnce(billing.charges, 'pay', 'after')
    await billing.run()

    let resume: () => void = () => undefined
    const held = new Promise<void>((done) => {
      resume = done
    })
    let reached: () => void = () => undefined
    const stalled = new Promise<void>((done) => {
      reached = done
    })
    const first = billing.run('2027-03-10', {
      minutes: 60,
      outside: {
        charges: {
          ...billing.charges,
          order: async (id) => {
            const state = await billing.charges.order(id)
            reached()
            await held
            return state
          },
        },
      },
    })
    await stalled
    await billing.run('2027-03-10', { minutes: 120 })
    resume()
    await first

    await expectChargedOnce()
  })

  it('after stopping before the order', async () => {
    await billing.client()
    failsOnce(billing.charges, 'createOrder')
    expect(await billing.run()).toMatchObject({ errors: 1, paid: 0 })
    expect(await lastNumber()).toBe(0)

    await billing.run('2027-03-10', { minutes: 60 })
    await expectChargedOnce()
    expect(billing.charges.orders.size).toBe(1)
  })

  it('after stopping between the order and the payment', async () => {
    await billing.client({ cards: ['card_a', 'card_b'] })
    failsOnce(billing.charges, 'pay')
    await billing.run()
    expect(billing.charges.captured()).toEqual([])

    await billing.run('2027-03-10', { minutes: 60 })
    await expectChargedOnce()
    // The same order, and the primary card again: the provider never heard of the first try.
    expect(billing.charges.orders.size).toBe(1)
    expect(billing.charges.captured()[0]?.card).toBe('card_a')
  })

  it('after the payment went through and its answer was lost', async () => {
    await billing.client()
    failsOnce(billing.charges, 'pay', 'after')
    await billing.run()
    expect(billing.charges.captured()).toHaveLength(1)
    expect(await charges()).toMatchObject([{ status: 'pending' }])

    // While the first run's claim holds, nobody else touches the charge.
    await billing.run('2027-03-10', { minutes: 5 })
    expect(await charges()).toMatchObject([{ status: 'pending' }])

    await billing.run('2027-03-10', { minutes: 60 })
    await expectChargedOnce()
  })

  it('after the payment and before the invoice, which takes no number until written', async () => {
    await billing.client()
    await billing.d1
      .prepare(
        `create trigger stop before insert on invoices
         begin select raise(abort, 'stopped'); end`,
      )
      .run()
    expect(await billing.run()).toMatchObject({ paid: 1, invoiced: 0, errors: 1 })
    // The batch is one transaction: the counter went back with the invoice.
    expect(await lastNumber()).toBe(0)
    expect(billing.mailer.sent).toHaveLength(0)

    await billing.d1.prepare('drop trigger stop').run()
    await billing.run('2027-03-10', { minutes: 60 })
    await expectChargedOnce()
  })

  it('after the invoice and before the email', async () => {
    await billing.client()
    const bucket = {
      get: billing.bucket.get.bind(billing.bucket),
      put: () => Promise.reject(new Error('the Worker stopped')),
    } as unknown as R2Bucket
    expect(await billing.run('2027-03-10', { outside: { bucket } })).toMatchObject({
      invoiced: 1,
      emailed: 0,
      errors: 1,
    })

    await billing.run('2027-03-11')
    await expectChargedOnce()
  })

  it('after the mail service refused the email', async () => {
    await billing.client()
    failsOnce(
      billing.mailer,
      'send',
      'before',
      Object.assign(new Error('try later'), { code: 'E_RATE_LIMIT_EXCEEDED' }),
    )
    expect(await billing.run()).toMatchObject({ emailed: 0, errors: 1 })

    await billing.run('2027-03-11')
    await expectChargedOnce()
    expect(await billing.rows('select error from emails_sent')).toEqual([{ error: null }])
  })

  it('never resends an email that may have gone', async () => {
    await billing.client()
    failsOnce(billing.mailer, 'send', 'after')
    await billing.run()
    await billing.run('2027-03-11')

    expect(billing.mailer.sent).toHaveLength(1)
    expect(await billing.rows('select sent_at, error from emails_sent')).toEqual([
      { sent_at: null, error: null },
    ])
  })
})

describe('invoice numbers', () => {
  it('have no gaps, and a charge that failed takes none', async () => {
    await billing.client({ cards: ['card_a'] })
    await billing.client({ cards: ['card_bad'] })
    await billing.client({ cards: ['card_c'] })
    billing.charges.outcomes.card_bad = 'refused'
    await billing.run()

    expect(await invoices()).toMatchObject([
      { number: 1, charge_id: 'ch_1_2027-03-10' },
      { number: 2, charge_id: 'ch_3_2027-03-10' },
    ])
    expect(await lastNumber()).toBe(2)
  })

  it('cover a charge the card page took', async () => {
    const client = await billing.client({ nextChargeOn: '2027-04-10' })
    await billing.d1
      .prepare(
        `insert into charges (id, client_id, period_start, period_end, plan_months, amount_ore,
           lines, status, provider_order_id, paid_at, created_at)
         values ('ch_from_card_page', ?, '2027-03-01', '2027-04-01', 1, 12300, '[]',
           'succeeded', 'order_x', '2027-03-09T10:00:00.000Z', '2027-03-09T10:00:00.000Z')`,
      )
      .bind(client)
      .run()
    // Two runs at once both find it, and only the one that writes the invoice counts it.
    const [first, second] = await Promise.all([billing.run(), billing.run()])

    expect(first.invoiced + second.invoiced).toBe(1)
    expect(await invoices()).toMatchObject([{ number: 1, charge_id: 'ch_from_card_page' }])
    expect(billing.charges.captured()).toEqual([])
    expect(billing.mailer.sent).toHaveLength(1)
  })

  it('date a payment made late at night by the day in Copenhagen', async () => {
    const client = await billing.client({ nextChargeOn: '2027-04-10' })
    // 23:30 UTC on the 8th is 00:30 on the 9th there.
    await billing.d1
      .prepare(
        `insert into charges (id, client_id, period_start, period_end, plan_months, amount_ore,
           lines, status, paid_at, created_at)
         values ('ch_late', ?, '2027-03-09', '2027-04-09', 1, 12300, '[]', 'succeeded',
           '2027-03-08T23:30:00.000Z', '2027-03-08T23:30:00.000Z')`,
      )
      .bind(client)
      .run()
    await billing.run()

    expect(billing.mailer.sent[0]?.text).toContain('Dagsetning: 9. mars 2027')
  })
})

describe('a total of 0', () => {
  const free = async (client: number) => {
    await billing.d1
      .prepare(
        `insert into discounts (client_id, kind, value, label, created_at)
         values (?, 'percent', 100, 'Frítt', '2027-01-01')`,
      )
      .bind(client)
      .run()
  }

  it.each([{ cards: ['card_a'] }, { cards: [] }])(
    'is invoiced without charging (cards: $cards)',
    async ({ cards }) => {
      const client = await billing.client({ cards })
      await free(client)
      await billing.run()

      expect(billing.charges.orders.size).toBe(0)
      expect(await invoices()).toMatchObject([
        { number: 1, amount_ore: 0, provider_order_id: null },
      ])
      expect(billing.mailer.sent).toHaveLength(1)
      expect(await subscription(client)).toMatchObject({ next_charge_on: '2027-04-10' })
    },
  )
})

describe('the cards', () => {
  it('are tried primary first, then the backups', async () => {
    await billing.client({ cards: ['card_primary', 'card_backup'] })
    billing.charges.outcomes.card_primary = 'refused'
    await billing.run()

    expect([...billing.charges.orders.values()][0]?.payments.map((p) => p.card)).toEqual([
      'card_primary',
      'card_backup',
    ])
    expect(billing.charges.captured()).toMatchObject([{ card: 'card_backup' }])
    expect(await billing.rows('select payment_method_id from charges')).toEqual([
      { payment_method_id: 2 },
    ])
  })

  it('are named on the receipt: the next charge goes to the primary, not a backup that paid', async () => {
    await billing.client({ cards: ['card_primary', 'card_backup'] })
    await billing.d1
      .prepare(`update payment_methods set last4 = '1111' where provider_id = 'card_primary'`)
      .run()
    billing.charges.outcomes.card_primary = 'refused'
    await billing.run()

    const text = billing.mailer.sent[0]?.text
    expect(text).toContain('skuldfærðar sjálfkrafa af Visa •••• 1111.')
    expect(text).not.toContain('sama korti')
  })

  it('all refusing leaves it owed from that day, with nothing tried again before the 3rd', async () => {
    const client = await billing.client({ cards: ['card_a', 'card_b'] })
    billing.charges.outcomes.card_a = 'refused'
    billing.charges.outcomes.card_b = 'refused'
    expect(await billing.run()).toMatchObject({ refused: 1, invoiced: 0 })
    await billing.run('2027-03-12')

    expect(await charges()).toMatchObject([{ status: 'failed' }])
    expect(await subscription(client)).toMatchObject({
      failed_since: '2027-03-10',
      failed_tries: 1,
      next_charge_on: '2027-03-10',
    })
    expect([...billing.charges.orders.values()][0]?.payments).toHaveLength(2)
    expect(await invoices()).toEqual([])
    // Only the word that it failed; what follows is in failed.test.ts.
    expect(billing.mailer.sent).toHaveLength(1)
  })

  it('are each asked once when one before them was rejected outright', async () => {
    await billing.client({ cards: ['card_a', 'card_b'] })
    billing.charges.outcomes.card_a = 'rejected'
    billing.charges.outcomes.card_b = 'inFlight'
    await billing.run()

    // The pending payment is declined later.
    const [order] = [...billing.charges.orders.values()]
    if (order?.payments[0]) order.payments[0].result = 'refused'
    expect(await billing.run('2027-03-10', { minutes: 60 })).toMatchObject({ refused: 1 })
    expect(order?.payments).toHaveLength(1)
  })

  it('wait for a payment the provider has not settled', async () => {
    await billing.client({ cards: ['card_a', 'card_b'] })
    billing.charges.outcomes.card_a = 'inFlight'
    expect(await billing.run()).toMatchObject({ waiting: 1, paid: 0, errors: 0 })
    expect(await billing.run('2027-03-11')).toMatchObject({ waiting: 1, errors: 0 })
    // After two days a person has to look, but no other card is asked meanwhile.
    expect(await billing.run('2027-03-13')).toMatchObject({ waiting: 1, errors: 1 })

    const [order] = [...billing.charges.orders.values()]
    expect(order?.payments).toHaveLength(1)
    if (order?.payments[0]) order.payments[0].result = 'paid'
    await billing.run('2027-03-12')
    await expectChargedOnce()
  })
})

describe('not charged', () => {
  it.each([
    ['paused', { pausedOn: '2027-03-01' }],
    ['locked', { lockedOn: '2027-03-01' }],
    ['cancelled', { cancelOn: '2027-03-10' }],
    ['ended', { endedOn: '2027-03-01' }],
    ['without a next payment', { nextChargeOn: null }],
  ])('a client that is %s', async (_, state) => {
    await billing.client(state)
    await billing.run()
    expect(await charges()).toEqual([])
    expect(billing.charges.orders.size).toBe(0)
    expect(billing.mailer.sent).toEqual([])
  })

  it('a client without a card, who stays due until there is one', async () => {
    const client = await billing.client({ cards: [] })
    expect(await billing.run()).toMatchObject({ noCard: 1, opened: 0 })
    expect(await charges()).toEqual([])
    expect(await subscription(client)).toMatchObject({
      next_charge_on: '2027-03-10',
      failed_since: null,
    })
  })

  it('a client paused after a run that stopped before asking for anything', async () => {
    const client = await billing.client()
    failsOnce(billing.charges, 'createOrder')
    await billing.run()
    await billing.d1
      .prepare(`update subscriptions set paused_on = '2027-03-10' where client_id = ?`)
      .bind(client)
      .run()
    await billing.run('2027-03-11')

    expect(await charges()).toEqual([])
    expect(billing.charges.captured()).toEqual([])
  })
})

describe('due dates', () => {
  /** Charges on each due date in turn and returns the dates that followed. */
  async function follow(from: string, times: number, planMonths = 1) {
    const client = await billing.client({ nextChargeOn: from, planMonths })
    const dates: unknown[] = []
    let day = from
    for (let i = 0; i < times; i++) {
      await billing.run(day)
      day = String((await subscription(client))?.next_charge_on)
      dates.push(day)
    }
    return dates
  }

  it('stay on the 31st through shorter months', async () => {
    expect(await follow('2027-01-31', 4)).toEqual([
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
      '2027-05-31',
    ])
  })

  it('take in 29 February', async () => {
    expect(await follow('2028-01-31', 2)).toEqual(['2028-02-29', '2028-03-31'])
  })

  it('return to 29 February from a yearly plan that started on it', async () => {
    expect(await follow('2028-02-29', 4, 12)).toEqual([
      '2029-02-28',
      '2030-02-28',
      '2031-02-28',
      '2032-02-29',
    ])
  })
})

describe('a dry run', () => {
  it('writes, charges and sends nothing', async () => {
    const client = await billing.client()
    expect(await billing.run('2027-03-10', { dry: true })).toMatchObject({
      dryRun: true,
      opened: 1,
    })
    expect(await charges()).toEqual([])
    expect(await audited()).toEqual([])
    expect(billing.charges.orders.size).toBe(0)
    expect(billing.mailer.sent).toEqual([])
    expect(await subscription(client)).toMatchObject({ next_charge_on: '2027-03-10' })
  })
})

describe('the Cron Trigger', () => {
  const env = (vars: Partial<Env> = {}): Env => ({ DB: billing.d1, LINK_SECRET: 'x', ...vars })

  it.each([
    ['summer', '2027-07-01T05:00:00Z', '2027-07-01T06:00:00Z'],
    ['winter', '2027-12-01T06:00:00Z', '2027-12-01T05:00:00Z'],
  ])('runs at 07:00 in Copenhagen in %s, not at the other hour', async (_, seven, other) => {
    expect(await scheduledRun(env(), new Date(seven))).toMatchObject({ dryRun: true })
    expect(await scheduledRun(env(), new Date(other))).toBeNull()
  })

  const at = new Date('2027-03-10T06:00:00Z')
  /** Everything a run that charges needs, with the fake provider. */
  const on = (vars: Partial<Env> = {}) => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('', { status: 503 })))
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    return env({
      DAILY_CHARGE: 'fake',
      SELLER: JSON.stringify(testSeller),
      EMAIL: billing.mailer,
      INVOICES: billing.bucket,
      ...vars,
    })
  }

  it('is a dry run until DAILY_CHARGE says otherwise', async () => {
    await billing.client()
    const summary = await scheduledRun(on({ DAILY_CHARGE: 'true', GATEWAY: 'fake' }), at)
    expect(summary).toMatchObject({ dryRun: true, opened: 1 })
    expect(await charges()).toEqual([])
  })

  it('charges the fake only when DAILY_CHARGE asks for it', async () => {
    await billing.client()
    // The card page's fake must not let a live run mark charges paid.
    await expect(scheduledRun(on({ DAILY_CHARGE: 'live', GATEWAY: 'fake' }), at)).rejects.toThrow(
      'GATEWAY',
    )
    expect(await charges()).toEqual([])

    expect(await scheduledRun(on(), at)).toMatchObject({ dryRun: false, emailed: 1 })
    expect(billing.mailer.sent[0]?.subject).toMatch(/^\[PRÓFUN\] /)
  })

  it('fails loudly when something is missing', async () => {
    await billing.client()
    await expect(scheduledRun(env({ DAILY_CHARGE: 'fake' }), at)).rejects.toThrow(
      'SELLER, EMAIL, INVOICES',
    )
    expect(await charges()).toEqual([])
  })

  it('is reported as failed when a step failed', async () => {
    await billing.client()
    failsOnce(billing.mailer, 'send')
    await expect(scheduledRun(on(), at)).rejects.toThrow('1 step(s) failed')
    // The rest of the run still happened.
    expect(await invoices()).toMatchObject([{ number: 1 }])
  })
})
