import { drizzle } from 'drizzle-orm/d1'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { failsOnce, slow, type TestBilling, testBilling } from '../test/job'
import { emptySummary } from './context'
import { lookUpOrder } from './reconcile'
import { retryNow } from './retry'

/* A payment that fails on 10 March: tried again on the 13th and 17th, the lock due 10 April. */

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

const charges = () =>
  billing.rows('select id, status, retry, attempts, provider_order_id from charges order by id')
const subscription = async () => (await billing.rows('select * from subscriptions'))[0]
const subjects = () => billing.mailer.sent.map((m) => m.subject)
const payments = () =>
  [...billing.charges.orders.values()].flatMap((o) => o.payments.map((p) => p.card))

/** A client with a site and a contact, whose only card is refused. */
async function refused(cards = ['card_a']) {
  const id = await billing.client({ cards })
  await billing.d1
    .prepare(`update clients set domain = 'daemi.example', contact_name = 'Anna Dæmisdóttir'`)
    .run()
  for (const card of cards) billing.charges.outcomes[card] = 'refused'
  return id
}

const byClient = (clientId: number, day = '2027-03-11', minutes = 0) => {
  const now = () => new Date(Date.parse(`${day}T12:00:00Z`) + minutes * 60_000)
  return retryNow(
    { db: drizzle(billing.d1), day, now, charges: billing.charges, summary: emptySummary(false) },
    clientId,
    'admin@example.com',
  )
}

describe('the tries', () => {
  it('are made on day 0, 3 and 7, each with its email, and then no more', async () => {
    await refused(['card_a', 'card_b'])
    const emailed: number[] = []
    // Each try's day with its neighbours, and well past the last.
    for (const day of [10, 11, 12, 13, 14, 16, 17, 18, 24, 31]) {
      const summary = await billing.run(`2027-03-${String(day)}`)
      if (summary.emailed) emailed.push(day)
      expect(summary.errors).toBe(0)
    }

    expect(emailed).toEqual([10, 13, 17])
    // Both cards each time, and nothing after the third.
    expect(payments()).toHaveLength(6)
    expect(billing.charges.orders.size).toBe(3)
    expect(await subscription()).toMatchObject({ failed_tries: 3, failed_since: '2027-03-10' })
    expect(await charges()).toMatchObject([{ status: 'failed', retry: null }])
    expect(await billing.rows('select key from emails_sent order by id')).toEqual([
      { key: 'payment-failed:ch_1_2027-03-10:1' },
      { key: 'payment-failed:ch_1_2027-03-10:2' },
      { key: 'payment-failed:ch_1_2027-03-10:3' },
    ])
  })

  it('make nothing twice when the job runs again the same day', async () => {
    await refused()
    await billing.run()
    await billing.run('2027-03-13')
    expect(await billing.run('2027-03-13', { minutes: 60 })).toMatchObject({
      retried: 0,
      emailed: 0,
    })
    await Promise.all([billing.run('2027-03-17'), billing.run('2027-03-17')])

    expect(payments()).toHaveLength(3)
    expect(billing.mailer.sent).toHaveLength(3)
    expect(await subscription()).toMatchObject({ failed_tries: 3 })
  })

  it('charge once when two runs overlap on a try', async () => {
    await refused()
    await billing.run()
    billing.charges.outcomes.card_a = 'paid'
    const both = { outside: { charges: slow(billing.charges) } }
    await Promise.all([billing.run('2027-03-13', both), billing.run('2027-03-13', both)])
    await billing.run('2027-03-13', { minutes: 60 })

    expect(billing.charges.captured()).toHaveLength(1)
    expect(await billing.rows('select number from invoices')).toEqual([{ number: 1 }])
  })

  it('end the failure when one goes through', async () => {
    await refused()
    await billing.run()
    billing.charges.outcomes.card_a = 'paid'
    expect(await billing.run('2027-03-13')).toMatchObject({
      retried: 1,
      paid: 1,
      invoiced: 1,
      emailed: 1,
    })
    await billing.run('2027-03-17')

    expect(await subscription()).toMatchObject({
      failed_since: null,
      failed_tries: 0,
      next_charge_on: '2027-04-10',
    })
    expect(subjects()).toHaveLength(2)
    expect(subjects()[1]).toContain('Reikningur')
  })

  it('pick up after stopping before a payment was asked', async () => {
    await refused()
    await billing.run()
    billing.charges.outcomes.card_a = 'paid'
    failsOnce(billing.charges, 'pay')
    expect(await billing.run('2027-03-13')).toMatchObject({ errors: 1 })
    await billing.run('2027-03-13', { minutes: 60 })

    expect(billing.charges.captured()).toHaveLength(1)
    // The first try's order, and one for the retry.
    expect(billing.charges.orders.size).toBe(2)
    expect(await subscription()).toMatchObject({ failed_since: null })
  })

  it('wait for the bank, and count once it answers', async () => {
    await refused()
    await billing.run()
    billing.charges.outcomes.card_a = 'inFlight'
    // Waiting is not being stuck, although the charge is days old.
    expect(await billing.run('2027-03-13')).toMatchObject({ waiting: 1, errors: 0, emailed: 0 })
    expect(await billing.run('2027-03-14')).toMatchObject({ waiting: 1, retried: 0, errors: 0 })
    expect(await subscription()).toMatchObject({ failed_tries: 1 })

    const order = [...billing.charges.orders.values()].at(-1)
    if (order?.payments[0]) order.payments[0].result = 'refused'
    expect(await billing.run('2027-03-15')).toMatchObject({ refused: 1, emailed: 1 })
    expect(await subscription()).toMatchObject({ failed_tries: 2 })
  })

  it('are not made on a closed site', async () => {
    await refused()
    await billing.run()
    await billing.d1.prepare(`update subscriptions set locked_on = '2027-03-12'`).run()
    expect(await billing.run('2027-03-13')).toMatchObject({ retried: 0, emailed: 0 })
    expect(payments()).toHaveLength(1)
  })

  it('still collect what a cancelled client owes', async () => {
    await refused()
    await billing.run()
    await billing.d1.prepare(`update subscriptions set cancel_on = '2027-04-10'`).run()
    billing.charges.outcomes.card_a = 'paid'
    expect(await billing.run('2027-03-13')).toMatchObject({ paid: 1 })
  })

  it('count, and say so, when the client has no card left', async () => {
    await refused()
    await billing.run()
    await billing.d1.prepare(`update payment_methods set removed_at = '2027-03-11'`).run()
    expect(await billing.run('2027-03-13')).toMatchObject({ refused: 1, emailed: 1 })

    expect(await subscription()).toMatchObject({ failed_tries: 2 })
    expect(await charges()).toMatchObject([{ status: 'failed' }])
    expect(billing.mailer.sent[1]?.text).toContain('ekkert greiðslukort er skráð')
  })

  it("leave the card page's unanswered payment alone", async () => {
    await refused()
    await billing.run()
    await billing.d1.prepare(`update charges set status = 'pending'`).run()
    expect(await billing.run('2027-03-13')).toMatchObject({ retried: 0, waiting: 0, emailed: 0 })
    expect(payments()).toHaveLength(1)
  })

  it('are only logged by a dry run', async () => {
    await refused()
    await billing.run()
    expect(await billing.run('2027-03-13', { dry: true })).toMatchObject({ retried: 1 })

    expect(await charges()).toMatchObject([{ status: 'failed' }])
    expect(payments()).toHaveLength(1)
    expect(billing.mailer.sent).toHaveLength(1)
  })
})

describe('the email after a try', () => {
  it('says what was tried, when it is tried again and when the site closes', async () => {
    await refused()
    await billing.run()
    await billing.run('2027-03-13')
    await billing.run('2027-03-17')
    const [first, second, third] = billing.mailer.sent

    expect(first).toMatchObject({
      to: 'bokhald1@example.com',
      from: { email: 'greidslur@norduo.com' },
      replyTo: 'hallo@example.com',
      subject: '[PRÓFUN] Greiðsla mistókst: daemi.example lokast 10. apríl ef ekki er greitt',
    })
    expect(first?.text).toContain('Kortið var ekki samþykkt, Anna.')
    expect(first?.text).toContain(
      'Við reyndum að taka 123 DKK fyrir hýsingu og viðhald á daemi.example fyrir tímabilið 10. mars – 9. apr. 2027, en Visa •••• 4242 hafnaði greiðslunni.',
    )
    expect(first?.text).toContain('Vefnum verður lokað 10. apríl 2027')
    expect(first?.text).toContain('Við reynum sjálf aftur 13. og 17. mars.')
    expect(first?.text).toContain('Laga greiðslu: https://daemi.example/vefstjorn/subscription')
    expect(first?.html).toContain('tilraun 1 af 3')
    expect(second?.text).toContain('Við reynum sjálf aftur 17. mars.')
    expect(third?.text).toContain('Sjálfvirkum tilraunum er lokið.')
    expect(first?.attachments.map((a) => a.contentId)).toEqual(['logo', 'alert', 'lock', 'card'])
  })

  it('has no link or site name when billing does not know the address', async () => {
    await billing.client({ cards: ['card_a'] })
    billing.charges.outcomes.card_a = 'refused'
    await billing.run()

    const [email] = billing.mailer.sent
    expect(email?.subject).toContain('vefurinn lokast')
    expect(email?.text).toContain('Kortið var ekki samþykkt.')
    expect(email?.text).not.toContain('https://')
    expect(email?.html).not.toContain('<a ')
  })

  it('is sent by a later run when the mail service refused it', async () => {
    await refused()
    failsOnce(
      billing.mailer,
      'send',
      'before',
      Object.assign(new Error('try later'), { code: 'E_RATE_LIMIT_EXCEEDED' }),
    )
    expect(await billing.run()).toMatchObject({ emailed: 0, errors: 1 })
    expect(await billing.run('2027-03-11')).toMatchObject({ emailed: 1 })
    expect(billing.mailer.sent).toHaveLength(1)
  })

  it('is sent again for a payment that fails another time', async () => {
    await refused()
    await billing.run()
    billing.charges.outcomes.card_a = 'paid'
    await billing.run('2027-03-13')
    billing.charges.outcomes.card_a = 'refused'
    expect(await billing.run('2027-04-10')).toMatchObject({ refused: 1, emailed: 1 })
    expect(subjects().filter((s) => s.includes('mistókst'))).toHaveLength(2)
  })
})

describe('the final warning', () => {
  const warnings = () => billing.mailer.sent.filter((m) => m.subject.includes('Lokaviðvörun'))

  it('goes once, two days before the lock', async () => {
    await refused()
    await billing.run()
    await billing.run('2027-03-13')
    await billing.run('2027-03-17')
    await billing.run('2027-04-07')
    expect(warnings()).toEqual([])

    await billing.run('2027-04-08')
    await billing.run('2027-04-09')
    expect(warnings()).toHaveLength(1)
    const [warning] = warnings()
    expect(warning?.subject).toBe('[PRÓFUN] Lokaviðvörun: daemi.example lokast eftir 2 daga')
    expect(warning?.text).toContain(
      'Okkur hefur ekki tekist að taka 123 DKK af Visa •••• 4242 síðan 10. mars. Ef ekkert breytist lokast daemi.example 10. apríl 2027.',
    )
    expect(warning?.text).toContain('Vefurinn helst opinn ef greitt er fyrir 10. apríl.')
    expect(warning?.text).toContain(
      'Eftir lokun þarf að greiða bæði mars og apríl, 246 DKK, til að opna vefinn aftur.',
    )
  })

  it('says one day when it is late, and nothing once the day has come', async () => {
    await refused()
    await billing.run()
    await billing.run('2027-04-09')
    expect(warnings()[0]?.subject).toContain('lokast eftir 1 dag')

    await billing.d1.prepare('delete from emails_sent').run()
    billing.mailer.sent.length = 0
    expect(await billing.run('2027-04-10')).toMatchObject({ emailed: 0 })
  })

  it('names only the unpaid period on a longer plan', async () => {
    await billing.client({ planMonths: 6, cards: ['card_a'] })
    billing.charges.outcomes.card_a = 'refused'
    await billing.run()
    await billing.run('2027-04-08')

    expect(warnings()[0]?.text).toContain('Eftir lokun þarf að greiða ógreidda tímabilið, ')
  })

  it('is not sent once the debt is paid', async () => {
    await refused()
    await billing.run()
    billing.charges.outcomes.card_a = 'paid'
    await billing.run('2027-03-13')
    await billing.run('2027-04-08')
    expect(warnings()).toEqual([])
  })
})

describe("the client's own try", () => {
  it('pays what is owed, for the next run to invoice', async () => {
    const client = await refused()
    await billing.run()
    billing.charges.outcomes.card_a = 'paid'
    expect(await byClient(client)).toBe('paid')

    expect(billing.charges.captured()).toHaveLength(1)
    expect(await subscription()).toMatchObject({
      failed_since: null,
      failed_tries: 0,
      next_charge_on: '2027-04-10',
    })
    expect(
      await billing.rows(`select actor from audit_log where action = 'charge.retried'`),
    ).toEqual([{ actor: 'admin@example.com' }])
    expect(await billing.run('2027-03-12')).toMatchObject({ invoiced: 1, emailed: 1 })
  })

  it('that is refused counts as none of the three and sends nothing', async () => {
    const client = await refused()
    await billing.run()
    expect(await byClient(client)).toBe('declined')
    expect(await byClient(client, '2027-03-11', 1)).toBe('declined')

    expect(await subscription()).toMatchObject({ failed_tries: 1, failed_since: '2027-03-10' })
    expect(billing.mailer.sent).toHaveLength(1)
    // The automatic tries go on as before.
    expect(await billing.run('2027-03-13')).toMatchObject({ retried: 1, refused: 1 })
    expect(await subscription()).toMatchObject({ failed_tries: 2 })
  })

  it('is possible after the third', async () => {
    const client = await refused()
    await billing.run()
    await billing.run('2027-03-13')
    await billing.run('2027-03-17')
    billing.charges.outcomes.card_a = 'paid'
    expect(await byClient(client, '2027-03-20')).toBe('paid')
  })

  it('charges once when pressed twice at the same time', async () => {
    const client = await refused()
    await billing.run()
    billing.charges.outcomes.card_a = 'paid'
    const results = await Promise.all([byClient(client), byClient(client)])

    expect(results.filter((r) => r === 'paid')).toHaveLength(1)
    expect(billing.charges.captured()).toHaveLength(1)
  })

  it('takes nothing while the bank has not answered', async () => {
    const client = await refused(['card_a', 'card_b'])
    await billing.run()
    billing.charges.outcomes.card_a = 'inFlight'
    expect(await byClient(client)).toBe('pending')
    expect(await byClient(client, '2027-03-11', 60)).toBe('unavailable')
    expect(payments()).toHaveLength(3)

    const order = [...billing.charges.orders.values()].at(-1)
    if (order?.payments[0]) order.payments[0].result = 'paid'
    await billing.run('2027-03-12')
    expect(billing.charges.captured()).toHaveLength(1)
    expect(await subscription()).toMatchObject({ failed_since: null })
  })

  it('can be asked five times in a day, and again the next', async () => {
    const client = await refused()
    await billing.run()
    for (let minute = 0; minute < 5; minute++) {
      expect(await byClient(client, '2027-03-11', minute)).toBe('declined')
    }

    expect(await byClient(client, '2027-03-11', 5)).toBe('tooMany')
    expect(payments()).toHaveLength(6)
    expect(await byClient(client, '2027-03-12', 10)).toBe('declined')
  })

  it('leaves the charge as it was when the provider can not be reached', async () => {
    const client = await refused()
    await billing.run()
    billing.charges.outcomes.card_a = 'paid'
    failsOnce(billing.charges, 'createOrder')
    expect(await byClient(client)).toBe('unavailable')

    expect(await charges()).toMatchObject([{ status: 'failed', retry: null }])
    expect(await byClient(client, '2027-03-11', 1)).toBe('paid')
  })

  it('is pending when the answer to a payment was lost', async () => {
    const client = await refused()
    await billing.run()
    billing.charges.outcomes.card_a = 'paid'
    failsOnce(billing.charges, 'pay', 'after')
    expect(await byClient(client)).toBe('pending')

    await billing.run('2027-03-12')
    expect(billing.charges.captured()).toHaveLength(1)
    expect(await subscription()).toMatchObject({ failed_since: null })
  })

  it.each([
    ['nothing has failed', `update subscriptions set failed_since = null`],
    ['the site is closed', `update subscriptions set locked_on = '2027-03-11'`],
    ['there is no card', `update payment_methods set removed_at = '2027-03-11'`],
  ])('is not made when %s', async (_, change) => {
    const client = await refused()
    await billing.run()
    billing.charges.outcomes.card_a = 'paid'
    await billing.d1.prepare(change).run()

    expect(await byClient(client)).toBe('unavailable')
    expect(payments()).toHaveLength(1)
  })
})

describe('a paused subscription that owes', () => {
  it('is neither tried nor written to', async () => {
    await refused()
    await billing.run()
    await billing.d1.prepare(`update subscriptions set paused_on = '2027-03-11'`).run()

    for (const day of ['2027-03-13', '2027-03-17', '2027-04-08']) await billing.run(day)

    expect(payments()).toHaveLength(1)
    expect(billing.mailer.sent).toHaveLength(1)
  })

  it('is not asked for a try that was taken up before the pause, which waits for its end', async () => {
    await refused()
    await billing.run()
    failsOnce(billing.charges, 'createOrder')
    expect(await billing.run('2027-03-13')).toMatchObject({ retried: 1, errors: 1 })
    await billing.d1.prepare(`update subscriptions set paused_on = '2027-03-13'`).run()

    await billing.run('2027-03-13', { minutes: 60 })
    expect(payments()).toHaveLength(1)
    expect(await charges()).toMatchObject([{ status: 'failed', retry: null }])
    expect(await subscription()).toMatchObject({ failed_tries: 1 })

    await billing.d1.prepare(`update subscriptions set paused_on = null`).run()
    expect(await billing.run('2027-03-14')).toMatchObject({ retried: 1, refused: 1 })
  })
})

describe('a retry and the webhook', () => {
  /** The webhook's look-up of one order, as an event about it makes. */
  const event = (orderId: string, day = '2027-03-13') => {
    const now = () => new Date(`${day}T12:00:00Z`)
    const db = drizzle(billing.d1)
    const summary = emptySummary(false)
    return lookUpOrder({ db, day, now, summary, charges: billing.charges }, orderId, true)
  }
  const orders = () => [...billing.charges.orders.keys()]
  /** What the provider now says about the last payment on `orderId`. */
  const answer = (orderId: string | undefined, result: 'paid' | 'refused') => {
    const payment = billing.charges.orders.get(orderId ?? '')?.payments.at(-1)
    if (!payment) throw new Error('no payment')
    payment.result = result
  }
  const audited = async (action: string) =>
    (await billing.rows(`select id from audit_log where action = '${action}'`)).length

  /** The try of 13 March asked and not yet answered: the orders of both rounds. */
  async function retrying() {
    await refused()
    await billing.run()
    billing.charges.outcomes.card_a = 'inFlight'
    await billing.run('2027-03-13')
    const [first, second] = orders()
    if (!first || !second) throw new Error('no orders')
    return { first, second }
  }

  it('settles a retry the webhook finds paid, however often it is told', async () => {
    const { second } = await retrying()
    answer(second, 'paid')

    expect(await event(second)).toBe('done')
    expect(await event(second)).toBe('done')

    expect(await charges()).toMatchObject([{ status: 'succeeded', retry: null }])
    expect(await subscription()).toMatchObject({ failed_since: null, failed_tries: 0 })
    expect(await audited('charge.succeeded')).toBe(1)
    expect(await audited('charge.paid_twice')).toBe(0)
    await billing.run('2027-03-17')
    expect(billing.charges.captured()).toHaveLength(1)
  })

  it('counts a retry the webhook finds refused once, and makes the next on its day', async () => {
    const { second } = await retrying()
    answer(second, 'refused')

    expect(await event(second)).toBe('done')
    expect(await event(second)).toBe('done')

    expect(await charges()).toMatchObject([{ status: 'failed', retry: null }])
    expect(await subscription()).toMatchObject({ failed_since: '2027-03-10', failed_tries: 2 })
    expect(await audited('charge.failed')).toBe(2)
    expect(payments()).toHaveLength(2)

    await billing.run('2027-03-16')
    expect(payments()).toHaveLength(2)
    billing.charges.outcomes.card_a = 'refused'
    await billing.run('2027-03-17')
    expect(payments()).toHaveLength(3)
    expect(await subscription()).toMatchObject({ failed_tries: 3 })
  })

  it('asks nothing more on a late event about an earlier round', async () => {
    const { first } = await retrying()

    expect(await event(first)).toBe('done')

    expect(payments()).toHaveLength(2)
    expect(await charges()).toMatchObject([{ status: 'pending' }])
    expect(await subscription()).toMatchObject({ failed_tries: 1 })
    // The daily job's collect has it, so reconcile doesn't look at it a second time.
    expect(await billing.run('2027-03-14')).toMatchObject({ waiting: 1, errors: 0 })
  })

  it('asks no other card once the webhook has settled the charge under a run', async () => {
    await refused(['card_a', 'card_b'])
    await billing.run()
    const [first] = orders()
    const pay = billing.charges.pay.bind(billing.charges)
    billing.charges.pay = async (order, card) => {
      billing.charges.pay = pay
      const result = await pay(order, card)
      // The first round's payment turns out to have gone through after all.
      answer(first, 'paid')
      await event(first ?? '')
      return result
    }

    await billing.run('2027-03-13')

    expect(payments()).toEqual(['card_a', 'card_b', 'card_a'])
    expect(await charges()).toMatchObject([{ status: 'succeeded', retry: null }])
    expect(await subscription()).toMatchObject({ failed_since: null, failed_tries: 0 })
  })
})
