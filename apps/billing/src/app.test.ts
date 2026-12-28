import type { SubscriptionView } from '@norduo/cms/subscription'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { app, USER_HEADER } from './app'
import { SEED_ADMIN, SEED_EDITOR, SEED_STATES, seedSql, type SeedState } from './seed'
import { testDatabase } from './test/d1'

const TODAY = '2030-03-15'
const SITE = 'demo'

let db: Awaited<ReturnType<typeof testDatabase>>

beforeAll(async () => {
  db = await testDatabase()
})
afterAll(async () => {
  await db.dispose()
})

const seed = (state: SeedState) => db.run(seedSql(state, SITE, TODAY).split('\n'))

const request = (path: string, user?: string, method = 'GET') =>
  app.request(path, { method, headers: user ? { [USER_HEADER]: user } : {} }, { DB: db.d1 })

async function view(state: SeedState): Promise<SubscriptionView> {
  await seed(state)
  const res = await request(`/sites/${SITE}/billing`, SEED_ADMIN)
  expect(res.status).toBe(200)
  return res.json()
}

describe('GET /sites/:site/billing', () => {
  it('answers administrators only', async () => {
    await seed('active')
    for (const user of [undefined, SEED_EDITOR, 'stranger@example.com', 'not an address']) {
      expect((await request(`/sites/${SITE}/billing`, user)).status, String(user)).toBe(403)
    }
    // Another site's administrator isn't one here.
    expect((await request('/sites/other/billing', SEED_ADMIN)).status).toBe(403)
  })

  it('takes the address as Access spells it', async () => {
    await seed('active')
    expect((await request(`/sites/${SITE}/billing`, 'Admin@Example.com')).status).toBe(200)
  })

  it('renders every seeded state', async () => {
    const states: Record<string, string> = {}
    for (const state of SEED_STATES) states[state] = (await view(state)).state
    expect(states).toEqual({
      active: 'active',
      noCard: 'noCard',
      failed1: 'failed',
      failed3: 'failed',
      locked: 'locked',
      ended: 'ended',
    })
  })

  it('active: the next payment with its discount and credit, cards, consent and invoices', async () => {
    const active = await view('active')
    expect(active.payment).toMatchObject({
      date: '2030-04-01',
      total: 37_500,
      lines: [
        { kind: 'plan', months: 1, amount: 50_000 },
        { kind: 'discount', amount: -5_000 },
        { kind: 'credit', amount: -7_500 },
      ],
    })
    expect(active.plans.map((p) => p.total)).toEqual([50_000, 285_000, 540_000])
    expect(active.cards.map((c) => [c.last4, c.primary])).toEqual([
      ['1111', true],
      ['4444', false],
    ])
    expect(active.consent?.termsVersion).toBe('v1')
    expect(active.history.map((h) => h.number)).toEqual(['2030-0003', '2030-0002', '2030-0001'])
    expect(active.iskRate).toBe(20)
    expect(active.dunning).toBeNull()
  })

  it('no card: nothing scheduled and no history', async () => {
    const noCard = await view('noCard')
    expect(noCard.payment).toBeNull()
    expect(noCard.cards).toEqual([])
    expect(noCard.history).toEqual([])
  })

  it('dates the exchange rate to the day it was stored', async () => {
    // The latest invoice's, or the unpaid charge's while one is owed.
    expect(await view('active')).toMatchObject({ iskRate: 20, iskRateDate: '2030-03-01' })
    expect(await view('failed1')).toMatchObject({ iskRate: 20, iskRateDate: '2030-03-14' })
    expect(await view('noCard')).toMatchObject({ iskRate: null, iskRateDate: null })
  })

  it('dates an invoice’s rate to its charge, and passes over a credit note’s', async () => {
    await seed('active')
    await db.run([
      "insert into charges (id, client_id, period_start, period_end, plan_months, amount_ore, lines, status, isk_rate, created_at) values ('retried', 1, '2030-03-01', '2030-04-01', 1, 50000, '[]', 'succeeded', 19.5, '2030-03-02T07:00:00.000Z')",
      "insert into invoices (number, client_id, charge_id, kind, issued_on, period_start, period_end, amount_ore, lines, isk_rate, created_at) values (4, 1, 'retried', 'invoice', '2030-03-09', '2030-03-01', '2030-04-01', 50000, '[]', 19.5, '2030-03-09T07:00:00.000Z')",
      // A credit note keeps the rate of the invoice it reverses, so its own day says nothing.
      "insert into invoices (number, client_id, kind, reverses_number, issued_on, period_start, period_end, amount_ore, lines, isk_rate, created_at) values (5, 1, 'credit_note', 1, '2030-03-12', '2030-01-01', '2030-02-01', -50000, '[]', 20, '2030-03-12T07:00:00.000Z')",
    ])
    const res = await request(`/sites/${SITE}/billing`, SEED_ADMIN)
    expect(await res.json<SubscriptionView>()).toMatchObject({
      iskRate: 19.5,
      iskRateDate: '2030-03-02',
    })
  })

  it('counts days in Copenhagen, where it is already tomorrow at 23:30 UTC', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2030-03-15T23:30:00.000Z'))
    await seed('active')
    await db.run([
      // A new price from the 16th, with no next payment to ask it of.
      "update subscriptions set next_charge_on = null, pending_price_ore = 60000, pending_price_from = '2030-03-16'",
      // The rate of a charge made just after midnight there.
      "insert into charges (id, client_id, period_start, period_end, plan_months, amount_ore, lines, status, isk_rate, created_at) values ('late', 1, '2030-03-01', '2030-04-01', 1, 50000, '[]', 'succeeded', 19.5, '2030-03-02T23:30:00.000Z')",
      "insert into invoices (number, client_id, charge_id, kind, issued_on, period_start, period_end, amount_ore, lines, isk_rate, created_at) values (4, 1, 'late', 'invoice', '2030-03-09', '2030-03-01', '2030-04-01', 50000, '[]', 19.5, '2030-03-09T07:00:00.000Z')",
    ])
    const res = await request(`/sites/${SITE}/billing`, SEED_ADMIN)
    const body = await res.json<SubscriptionView>()
    vi.useRealTimers()

    expect(body.plans[0]?.total).toBe(60_000)
    expect(body.iskRateDate).toBe('2030-03-03')
  })

  it('failed: the unpaid charge, the tries so far and the closing date', async () => {
    const first = await view('failed1')
    expect(first.failedTries).toBe(1)
    expect(first.payment).toMatchObject({ date: '2030-03-14', total: 50_000 })
    expect(first.dunning?.tries.map((t) => t.state)).toEqual(['failed', 'next', 'planned'])
    expect(first.dunning?.lockOn).toBe('2030-04-14')
    expect(first.history[0]).toMatchObject({ status: 'failed', number: null })

    const third = await view('failed3')
    expect(third.dunning?.tries.map((t) => t.state)).toEqual(['failed', 'failed', 'failed'])
  })

  it('locked on a monthly plan: the unpaid month and the new one', async () => {
    const locked = await view('locked')
    expect(locked.lockedOn).toBe('2030-03-08')
    expect(locked.payment?.total).toBe(100_000)
    expect(locked.payment?.lines.map((l) => l.kind === 'plan' && l.from)).toEqual([
      '2030-02-08',
      '2030-03-08',
    ])
  })

  it('locked on a yearly plan: only the unpaid period', async () => {
    await seed('locked')
    await db.run(["update charges set plan_months = 12 where status = 'failed'"])
    const res = await request(`/sites/${SITE}/billing`, SEED_ADMIN)
    expect((await res.json<SubscriptionView>()).payment?.total).toBe(50_000)
  })

  it('ended: closed, with the date the content is kept to', async () => {
    const ended = await view('ended')
    expect(ended.payment).toBeNull()
    expect(ended.contentKeptUntil).toBe('2032-02-28')
  })

  it('uses a new price from the date it takes effect, and a pending plan at the next payment', async () => {
    await seed('active')
    await db.run([
      "update subscriptions set pending_price_ore = 60000, pending_price_from = '2030-04-01', pending_plan_months = 6",
      'delete from discounts',
      'delete from credits',
    ])
    const res = await request(`/sites/${SITE}/billing`, SEED_ADMIN)
    const body = await res.json<SubscriptionView>()
    expect(body.payment?.total).toBe(342_000)
    expect(body).toMatchObject({ planMonths: 1, pendingPlanMonths: 6 })
  })

  it('cancelled while a payment is failing: what is owed still shows', async () => {
    await seed('failed1')
    await db.run(["update subscriptions set cancel_on = '2030-03-31'"])
    const res = await request(`/sites/${SITE}/billing`, SEED_ADMIN)
    const body = await res.json<SubscriptionView>()
    expect(body).toMatchObject({ state: 'cancelled', payment: { total: 50_000 } })
    expect(body.dunning?.tries).toHaveLength(3)
  })

  it('shows what is left of a partly used credit, the same as the next payment takes', async () => {
    await seed('active')
    await db.run(['update credits set used_ore = 5000'])
    const res = await request(`/sites/${SITE}/billing`, SEED_ADMIN)
    const body = await res.json<SubscriptionView>()
    expect(body.credits).toMatchObject([{ amount: 2_500, used: false }])
    expect(body.payment?.lines.at(-1)).toMatchObject({ kind: 'credit', amount: -2_500 })
  })

  it('shows a new price on the plans once it applies, with nothing scheduled', async () => {
    await seed('active')
    await db.run([
      "update subscriptions set paused_on = '2020-01-01', next_charge_on = null, pending_price_ore = 60000, pending_price_from = '2020-02-01'",
    ])
    const res = await request(`/sites/${SITE}/billing`, SEED_ADMIN)
    expect((await res.json<SubscriptionView>()).plans[0]?.total).toBe(60_000)
  })

  it('treats the first card as the main one when none is marked', async () => {
    await seed('active')
    await db.run(['update payment_methods set is_primary = 0'])
    const res = await request(`/sites/${SITE}/billing`, SEED_ADMIN)
    const body = await res.json<SubscriptionView>()
    expect(body.cards.map((c) => c.primary)).toEqual([true, false])
  })

  it('ignores an invite that expired before the first sign-in', async () => {
    await seed('active')
    await db.run([
      "update client_users set status = 'invited', invite_expires_at = '2020-01-01T00:00:00.000Z'",
    ])
    expect((await request(`/sites/${SITE}/billing`, SEED_ADMIN)).status).toBe(403)
    const seen = await request(`/sites/${SITE}/seen`, SEED_ADMIN, 'POST')
    expect(await seen.json()).toEqual({ role: null })
  })

  it('accepts a live invite at the first sign-in', async () => {
    await seed('active')
    await db.run([
      "update client_users set status = 'invited', invite_expires_at = '2999-01-01T00:00:00.000Z'",
    ])
    await request(`/sites/${SITE}/seen`, SEED_ADMIN, 'POST')
    const row = await db.d1
      .prepare('select status from client_users where email = ?')
      .bind(SEED_ADMIN)
      .first<{ status: string }>()
    expect(row?.status).toBe('active')
  })

  it.each([
    ['cancelled', "update subscriptions set cancel_on = '2030-03-31'"],
    ['paused', "update subscriptions set paused_on = '2030-03-01'"],
  ])('%s: nothing scheduled', async (state, sql) => {
    await seed('active')
    await db.run([sql])
    const res = await request(`/sites/${SITE}/billing`, SEED_ADMIN)
    expect(await res.json()).toMatchObject({ state, payment: null })
  })
})

describe('POST /sites/:site/seen', () => {
  const lastSeen = () =>
    db.d1
      .prepare('select email, last_seen_at from client_users order by email')
      .all<{ email: string; last_seen_at: string | null }>()
      .then((r) => r.results)

  it('records when a user was last seen and answers with the role', async () => {
    await seed('active')
    const res = await request(`/sites/${SITE}/seen`, SEED_EDITOR, 'POST')
    expect(await res.json()).toEqual({ role: 'editor', attention: false })
    const [admin, editor] = await lastSeen()
    expect(admin?.last_seen_at).toBeNull()
    expect(Date.parse(editor?.last_seen_at ?? '')).not.toBeNaN()
  })

  it('records nothing for someone who is not a user of the site', async () => {
    await seed('active')
    const res = await request(`/sites/${SITE}/seen`, 'stranger@example.com', 'POST')
    expect(await res.json()).toEqual({ role: null })
    expect((await lastSeen()).map((u) => u.last_seen_at)).toEqual([null, null])
  })

  // The dot in the menu comes with the role, so it has to agree with the Áskrift screen.
  it('says when the subscription needs an administrator, as the screen does', async () => {
    const dots: Record<string, boolean> = {}
    for (const state of SEED_STATES) {
      const screen = await view(state)
      const res = await request(`/sites/${SITE}/seen`, SEED_ADMIN, 'POST')
      const { attention } = await res.json<{ attention: boolean }>()
      expect(attention, state).toBe(screen.attention)
      dots[state] = attention
    }
    expect(dots).toEqual({
      active: false,
      noCard: true,
      failed1: true,
      failed3: true,
      locked: true,
      ended: true,
    })
  })

  it('shows no dot while the bank has the payment', async () => {
    await seed('failed1')
    await db.run(["update charges set status = 'pending', retry = null where status = 'failed'"])
    const res = await request(`/sites/${SITE}/seen`, SEED_ADMIN, 'POST')
    expect(await res.json()).toEqual({ role: 'admin', attention: false })
    const screen = await request(`/sites/${SITE}/billing`, SEED_ADMIN)
    expect(await screen.json()).toMatchObject({ pending: true, attention: false })
  })
})

describe('POST /sites/:site/retry', () => {
  const SELLER = JSON.stringify({
    name: 'Test ApS',
    address: 'Testgade 1',
    cvr: '00000000',
    email: 'hi@example.com',
    website: 'example.com',
  })
  // All a live daily job needs; the retry itself sends and stores nothing.
  const on = { DAILY_CHARGE: 'fake', SELLER, EMAIL: {}, INVOICES: {} }
  const retry = (user?: string, env: Record<string, unknown> = on) =>
    app.request(
      `/sites/${SITE}/retry`,
      { method: 'POST', headers: user ? { [USER_HEADER]: user } : {} },
      { DB: db.d1, ...env },
    )

  it('charges what is owed for an administrator', async () => {
    await seed('failed1')
    const res = await retry(SEED_ADMIN)
    expect(await res.json()).toEqual({ result: 'paid' })
    const after = await request(`/sites/${SITE}/billing`, SEED_ADMIN)
    expect(await after.json()).toMatchObject({ state: 'active', attention: false, dunning: null })
  })

  it('answers administrators only, and charges nothing for anyone else', async () => {
    await seed('failed1')
    for (const user of [undefined, SEED_EDITOR, 'stranger@example.com']) {
      expect((await retry(user)).status, String(user)).toBe(403)
    }
    const screen = await request(`/sites/${SITE}/billing`, SEED_ADMIN)
    expect(await screen.json()).toMatchObject({ state: 'failed' })
  })

  it('asks for no money unless the daily job is on with all it needs', async () => {
    await seed('failed1')
    for (const env of [{}, { ...on, DAILY_CHARGE: undefined }, { ...on, SELLER: undefined }]) {
      expect((await retry(SEED_ADMIN, env)).status).toBe(503)
    }
    const screen = await request(`/sites/${SITE}/billing`, SEED_ADMIN)
    expect(await screen.json()).toMatchObject({ state: 'failed', pending: false })
  })

  it('tries nothing when nothing has failed', async () => {
    await seed('active')
    expect(await (await retry(SEED_ADMIN)).json()).toEqual({ result: 'unavailable' })
  })
})
