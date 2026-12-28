import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { type Consent, finishTry, loadContext } from './card'
import { checkLink, type LinkPayload, makeLink } from './card-link'
import type { CardOutcome, ProviderReport } from './gateway'
import { seedSql } from './seed'
import { testDatabase } from './test/d1'

const SECRET = 'test-secret'
const CHARGE = 'prufa_charge_failed'
const CARD = {
  providerId: 'card_shared',
  brand: 'Visa',
  last4: '4242',
  expMonth: 12,
  expYear: 2045,
}
const CONSENT: Consent = {
  termsVersion: '2030-01',
  textHash: 'hash',
  userEmail: 'admin@example.test',
  ip: null,
}

let db: Awaited<ReturnType<typeof testDatabase>>
let before = { consents: 0, audit: 0, cards: 0 }

beforeAll(async () => {
  db = await testDatabase()
})
afterAll(async () => {
  await db.dispose()
})

const one = async (sql: string) => await db.d1.prepare(sql).first()
const count = async (table: string) =>
  (await db.d1.prepare(`select count(*) as n from ${table}`).first<{ n: number }>())?.n

/** An owed payment of 500 DKK that a discount and a credit took something off. */
beforeEach(async () => {
  await db.run(seedSql('failed1', 'demo', '2030-03-15').split('\n'))
  await db.run([
    `insert into discounts (id, client_id, kind, value, label, payments_total, payments_used, created_at)
       values (1, 1, 'percent', 10, 'Prufuafsláttur', 3, 1, '2030-01-01T00:00:00.000Z')`,
    `insert into credits (id, client_id, amount_ore, used_ore, reason, created_at)
       values (1, 1, 10000, 0, 'Inneign vegna prufu', '2030-01-01T00:00:00.000Z')`,
    `update charges set amount_ore = 43000, status = 'pending', try_started_at = '2030-03-15T10:00:00.000Z',
       try_id = 'hold-1', lines = '${JSON.stringify([
         { kind: 'plan', months: 1, from: '2030-03-01', amount: 50_000 },
         { kind: 'discount', id: 1, label: 'Prufuafsláttur', amount: -5_000 },
         { kind: 'credit', id: 1, label: 'Inneign vegna prufu', amount: -2_000 },
       ])}' where id = '${CHARGE}'`,
  ])
  before = {
    consents: (await count('consents')) ?? 0,
    audit: (await count('audit_log')) ?? 0,
    cards: (await count('payment_methods')) ?? 0,
  }
})

const link = async (): Promise<LinkPayload> => {
  const drizzled = drizzle(db.d1)
  const token = await makeLink(drizzled, SECRET, {
    clientId: 1,
    email: CONSENT.userEmail,
    returnTo: 'https://site.example/vefstjorn/subscription',
  })
  const checked = await checkLink(drizzled, SECRET, token)
  if (checked.status !== 'ok') throw new Error('link is not ok')
  return checked.payload
}

const context = async () => {
  const ctx = await loadContext(drizzle(db.d1), 1)
  if (!ctx) throw new Error('no client')
  return ctx
}

const report = (result: CardOutcome): ProviderReport => ({
  reference: CHARGE,
  amountOre: 43_000,
  result,
})

const saved: CardOutcome = { status: 'saved', card: CARD, orderId: 'order_1' }
const unpaid: CardOutcome = {
  status: 'savedUnpaid',
  card: CARD,
  orderId: 'order_1',
  reason: 'declined',
}

/**
 * Two links of one client finish with the same provider report. Both are started together, so
 * both read the charge as pending; the second's batch then waits until the first is done, so
 * it is the late write that finds the charge settled.
 */
async function race(first: CardOutcome, second: CardOutcome) {
  const [a, b] = [await link(), await link()]
  const ctx = await context()
  let release: () => void = () => undefined
  const firstDone = new Promise<void>((resolve) => {
    release = resolve
  })
  // A binding whose batch waits for the first save to finish.
  const late = new Proxy(db.d1, {
    get(target, key) {
      if (key === 'batch') {
        return async (statements: D1PreparedStatement[]) => {
          await firstDone
          return target.batch(statements)
        }
      }
      const value: unknown = Reflect.get(target, key)
      return typeof value === 'function' ? (value.bind(target) as unknown) : value
    },
  })
  const second$ = finishTry(drizzle(late), ctx, b, report(second), { primary: true }, CONSENT)
  const first$ = finishTry(drizzle(db.d1), ctx, a, report(first), { primary: true }, CONSENT)
  const winner = await first$
  release()
  return { results: [winner, await second$], links: [a, b] }
}

/** Nothing of a second settlement is left anywhere. */
async function expectSettledOnce(paid: boolean) {
  expect(await one(`select status from charges where id = '${CHARGE}'`)).toEqual({
    status: paid ? 'succeeded' : 'failed',
  })
  expect(await one('select payments_used from discounts where id = 1')).toEqual({
    payments_used: paid ? 2 : 1,
  })
  expect(await one('select used_ore from credits where id = 1')).toEqual({
    used_ore: paid ? 2_000 : 0,
  })
  // One save's worth, whichever of them it was.
  expect(await count('consents')).toBe(before.consents + 1)
  expect(await count('audit_log')).toBe(before.audit + 1)
  expect(await count('payment_methods')).toBe(before.cards + 1)
  if (paid) expect(await one('select failed_tries from subscriptions')).toEqual({ failed_tries: 0 })
}

describe('a payment settles once', () => {
  it('uses the discount and the credit once when two links save and pay it', async () => {
    const { results, links } = await race(saved, saved)
    expect(results.map((r) => r.status)).toEqual(['done', 'refused'])
    await expectSettledOnce(true)
    // The loser's link is given back: nothing of it was used.
    const used = await db.d1.prepare('select id from card_links where used_at is not null').all()
    expect(used.results.map((l) => l.id)).toEqual([links[0]?.id])
  })

  it('does not turn a paid charge back into a failed one', async () => {
    const { results } = await race(saved, unpaid)
    expect(results.map((r) => r.status)).toEqual(['done', 'refused'])
    await expectSettledOnce(true)
    expect(await one(`select provider_order_id from charges where id = '${CHARGE}'`)).toEqual({
      provider_order_id: 'order_1',
    })
  })

  it('does not pay a charge that a failed save already gave up', async () => {
    const { results } = await race(unpaid, saved)
    expect(results.map((r) => r.status)).toEqual(['done', 'refused'])
    await expectSettledOnce(false)
  })

  it('refuses a report for a payment that is paid already, and writes nothing', async () => {
    const drizzled = drizzle(db.d1)
    const ctx = await context()
    expect(
      (await finishTry(drizzled, ctx, await link(), report(saved), { primary: true }, CONSENT))
        .status,
    ).toBe('done')
    const again = await finishTry(
      drizzled,
      ctx,
      await link(),
      report(saved),
      { primary: true },
      CONSENT,
    )
    expect(again.status).toBe('refused')
    await expectSettledOnce(true)
  })
})
