import type { SubscriptionView } from '@norduo/cms/subscription'
import { drizzle } from 'drizzle-orm/d1'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { app, USER_HEADER } from './app'
import { checkReference, finishTry, loadContext } from './card'
import { checkLink, makeLink } from './card-link'
import { removeCard } from './manage-cards'
import { SEED_ADMIN, SEED_EDITOR, seedSql, type SeedState } from './seed'
import { testDatabase } from './test/d1'

const TODAY = '2030-03-15'
const SITE = 'demo'
/** The seed's cards: the primary one and a backup. */
const PRIMARY = 1
const BACKUP = 2
/** Another client's card. */
const THEIRS = 10

let db: Awaited<ReturnType<typeof testDatabase>>

beforeAll(async () => {
  db = await testDatabase()
})
afterAll(async () => {
  await db.dispose()
})

/** `state` for the site, and a second client on another site with one card. */
async function seed(state: SeedState) {
  await db.run(seedSql(state, SITE, TODAY).split('\n'))
  const at = `${TODAY}T07:00:00.000Z`
  await db.run([
    `insert into clients (id, site_id, name, billing_email, created_at) values (2, 'other', 'Annað prufufyrirtæki ehf.', 'annad@example.com', '${at}')`,
    `insert into subscriptions (client_id, monthly_price_ore, next_charge_on, created_at) values (2, 50000, '2030-04-01', '${at}')`,
    `insert into payment_methods (id, client_id, provider_id, brand, last4, exp_month, exp_year, is_primary, created_at) values (${String(THEIRS)}, 2, 'pm_other', 'Visa', '2222', 1, 2040, 1, '${at}')`,
  ])
}

const request = (method: string, path: string, user: string | undefined) =>
  app.request(path, { method, headers: user ? { [USER_HEADER]: user } : {} }, { DB: db.d1 })

const makePrimary = (card: number | string, user: string | undefined = SEED_ADMIN, site = SITE) =>
  request('POST', `/sites/${site}/cards/${String(card)}/primary`, user)

const remove = (card: number | string, user: string | undefined = SEED_ADMIN, site = SITE) =>
  request('DELETE', `/sites/${site}/cards/${String(card)}`, user)

/** Every saved card as stored, removed ones included. */
const stored = async () =>
  (
    await db.d1
      .prepare(
        'select id, client_id, is_primary, removed_at is not null as removed from payment_methods order by id',
      )
      .all<{ id: number; client_id: number; is_primary: number; removed: number }>()
  ).results

/** The ids of the site's client's cards that are live, and which of them are primary. */
async function cards() {
  const live = (await stored()).filter((c) => c.client_id === 1 && !c.removed)
  return {
    live: live.map((c) => c.id),
    primary: live.filter((c) => c.is_primary).map((c) => c.id),
  }
}

const audit = async () =>
  (
    await db.d1
      .prepare('select client_id, actor, action, detail from audit_log order by id')
      .all<{ client_id: number; actor: string; action: string; detail: string }>()
  ).results.map((row) => ({ ...row, detail: JSON.parse(row.detail) as unknown }))

/** Everything a card action could touch besides the cards: nothing here may move. */
const money = async () => ({
  charges: (await db.d1.prepare('select * from charges order by id').all()).results,
  subscriptions: (await db.d1.prepare('select * from subscriptions order by id').all()).results,
  invoices: (await db.d1.prepare('select * from invoices order by id').all()).results,
})

/** A charge on its way: `tryStarted` marks one held by a try on the card page. */
const pendingCharge = (tryStarted: boolean) =>
  db.run([
    `insert into charges (id, client_id, period_start, period_end, plan_months, amount_ore, lines, status, try_started_at, created_at) values ('prufa_pending', 1, '2030-04-01', '2030-05-01', 1, 50000, '[]', 'pending', ${tryStarted ? `'${TODAY}T07:00:00.000Z'` : 'null'}, '${TODAY}T07:00:00.000Z')`,
  ])

const end = () => db.run([`update subscriptions set ended_on = '2030-02-28' where client_id = 1`])

beforeEach(async () => {
  await seed('active')
})

describe('who may act on a card', () => {
  it('is an administrator of the client it belongs to', async () => {
    for (const user of [SEED_EDITOR, 'stranger@example.com', '']) {
      expect((await makePrimary(BACKUP, user)).status, user).toBe(403)
      expect((await remove(BACKUP, user)).status, user).toBe(403)
    }
    // An administrator here is nobody on another client's site.
    expect((await makePrimary(THEIRS, SEED_ADMIN, 'other')).status).toBe(403)
    expect((await remove(THEIRS, SEED_ADMIN, 'other')).status).toBe(403)
    expect(await cards()).toEqual({ live: [PRIMARY, BACKUP], primary: [PRIMARY] })
    expect(await audit()).toEqual([])
  })

  it("can't reach another client's card, which looks like no card at all", async () => {
    await end()
    const before = await stored()
    for (const card of [THEIRS, 999, 'abc', '1.5']) {
      for (const res of [await makePrimary(card), await remove(card)]) {
        expect(res.status, String(card)).toBe(404)
        expect(await res.json()).toEqual({ error: 'notFound' })
      }
    }
    expect(await stored()).toEqual(before)
    expect(await audit()).toEqual([])
  })
})

describe('make primary', () => {
  it('moves the mark, answers the new view and writes the log', async () => {
    const res = await makePrimary(BACKUP)
    expect(res.status).toBe(200)
    const view = await res.json<SubscriptionView>()
    expect(view.cards.map((c) => [c.id, c.primary])).toEqual([
      [BACKUP, true],
      [PRIMARY, false],
    ])
    expect(await cards()).toEqual({ live: [PRIMARY, BACKUP], primary: [BACKUP] })
    expect(await audit()).toEqual([
      {
        client_id: 1,
        actor: SEED_ADMIN,
        action: 'card.primary',
        detail: { paymentMethodId: BACKUP, last4: '4444' },
      },
    ])
    // Another client's mark stays where it was.
    expect((await stored()).find((c) => c.id === THEIRS)?.is_primary).toBe(1)
  })

  it('writes nothing for the card that is primary already', async () => {
    expect((await makePrimary(PRIMARY)).status).toBe(200)
    expect(await cards()).toEqual({ live: [PRIMARY, BACKUP], primary: [PRIMARY] })
    expect(await audit()).toEqual([])
  })

  it('refuses a removed card', async () => {
    await remove(BACKUP)
    expect((await makePrimary(BACKUP)).status).toBe(404)
    expect(await cards()).toEqual({ live: [PRIMARY], primary: [PRIMARY] })
  })

  it('takes no money, also while money is owed', async () => {
    for (const state of ['failed1', 'failed3', 'locked'] as const) {
      await seed(state)
      const before = await money()
      expect((await makePrimary(BACKUP)).status, state).toBe(200)
      expect(await money(), state).toEqual(before)
    }
  })

  it('leaves exactly one primary card when two requests race', async () => {
    await db.run([
      `insert into payment_methods (id, client_id, provider_id, brand, last4, exp_month, exp_year, is_primary, created_at) values (3, 1, 'pm_prufa_3', 'Visa', '3333', 1, 2040, 0, '${TODAY}T07:00:00.000Z')`,
    ])
    for (let i = 0; i < 5; i++) {
      const answers = await Promise.all([makePrimary(BACKUP), makePrimary(3), makePrimary(PRIMARY)])
      expect(answers.map((r) => r.status)).toEqual([200, 200, 200])
      expect((await cards()).primary).toHaveLength(1)
    }
  })
})

describe('remove', () => {
  it('drops a backup card, keeps its row and consent, and writes the log', async () => {
    const res = await remove(BACKUP)
    expect(res.status).toBe(200)
    const view = await res.json<SubscriptionView>()
    expect(view.cards.map((c) => c.id)).toEqual([PRIMARY])
    expect(await stored()).toEqual([
      { id: PRIMARY, client_id: 1, is_primary: 1, removed: 0 },
      { id: BACKUP, client_id: 1, is_primary: 0, removed: 1 },
      { id: THEIRS, client_id: 2, is_primary: 1, removed: 0 },
    ])
    expect(await audit()).toEqual([
      {
        client_id: 1,
        actor: SEED_ADMIN,
        action: 'card.removed',
        detail: { paymentMethodId: BACKUP, last4: '4444' },
      },
    ])
    // Once removed it is gone for the client too.
    expect((await remove(BACKUP)).status).toBe(404)
    expect(await audit()).toHaveLength(1)
  })

  it('refuses the primary card while there is another', async () => {
    for (const state of ['active', 'ended'] as const) {
      await seed(state)
      const res = await remove(PRIMARY)
      expect(res.status, state).toBe(409)
      expect(await res.json()).toEqual({ error: 'primary' })
      expect(await cards()).toEqual({ live: [PRIMARY, BACKUP], primary: [PRIMARY] })
      expect(await audit()).toEqual([])
    }
  })

  it('refuses the last card until the subscription has ended', async () => {
    const running: [string, string[]][] = [
      ['active', []],
      ['failed', [`update subscriptions set failed_since = '2030-03-14' where client_id = 1`]],
      ['locked', [`update subscriptions set locked_on = '2030-03-14' where client_id = 1`]],
      ['paused', [`update subscriptions set paused_on = '2030-03-14' where client_id = 1`]],
      [
        'cancelled, still paid for',
        [`update subscriptions set cancel_on = '2030-04-01' where client_id = 1`],
      ],
    ]
    for (const [name, sql] of running) {
      await seed('active')
      await db.run(sql)
      expect((await remove(BACKUP)).status, name).toBe(200)
      const res = await remove(PRIMARY)
      expect(res.status, name).toBe(409)
      expect(await res.json()).toEqual({ error: 'lastCard' })
      expect(await cards()).toEqual({ live: [PRIMARY], primary: [PRIMARY] })
    }
  })

  it('takes the last card once the subscription has ended', async () => {
    await end()
    await remove(BACKUP)
    const res = await remove(PRIMARY)
    expect(res.status).toBe(200)
    expect((await res.json<SubscriptionView>()).cards).toEqual([])
    expect(await cards()).toEqual({ live: [], primary: [] })
  })

  it('refuses while a payment is with the bank, which may still try any card', async () => {
    await pendingCharge(false)
    const res = await remove(BACKUP)
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'pending' })
    expect(await cards()).toEqual({ live: [PRIMARY, BACKUP], primary: [PRIMARY] })
    expect(await audit()).toEqual([])
    // Changing the order starts nothing, so it is allowed.
    const before = await money()
    expect((await makePrimary(BACKUP)).status).toBe(200)
    expect(await money()).toEqual(before)
  })

  it('is not held up by a try on the card page, which charges the card typed there', async () => {
    await pendingCharge(true)
    expect((await remove(BACKUP)).status).toBe(200)
  })

  it('leaves one primary card when it races making that card primary', async () => {
    for (let i = 0; i < 5; i++) {
      await seed('active')
      const calls = i % 2 === 0 ? [remove, makePrimary] : [makePrimary, remove]
      await Promise.all(calls.map(async (call) => call(BACKUP)))
      const after = await cards()
      expect(after.primary).toHaveLength(1)
      expect(after.live).toContain(after.primary[0])
      // Either it went before it could be made primary, or it became primary and stayed.
      expect([
        { live: [PRIMARY], primary: [PRIMARY] },
        { live: [PRIMARY, BACKUP], primary: [BACKUP] },
      ]).toContainEqual(after)
    }
  })

  it('writes one log entry when the same card is removed twice at once', async () => {
    const answers = await Promise.all([remove(BACKUP), remove(BACKUP)])
    expect(answers.map((r) => r.status).sort()).toEqual([200, 404])
    expect(await audit()).toHaveLength(1)
  })

  it('keeps one card primary when a backup is saved just as the only card goes', async () => {
    await end()
    await remove(BACKUP)
    const d1 = drizzle(db.d1)
    // The card page reads the client, with its one card, before the removal lands.
    const ctx = await loadContext(d1, 1)
    if (!ctx) throw new Error('no context')
    await remove(PRIMARY)

    const token = await makeLink(d1, 'test-secret', {
      clientId: 1,
      email: SEED_ADMIN,
      returnTo: 'https://site.example/vefstjorn/subscription',
    })
    const link = await checkLink(d1, 'test-secret', token)
    if (link.status !== 'ok') throw new Error(link.status)
    const card = {
      providerId: 'pm_new',
      brand: 'Visa',
      last4: '5555',
      expMonth: 1,
      expYear: 2040,
    }
    const finished = await finishTry(
      d1,
      ctx,
      link.payload,
      {
        reference: checkReference(link.payload.id),
        amountOre: 0,
        result: { status: 'saved', card, orderId: 'order_prufa' },
      },
      { primary: false },
      { termsVersion: 'v1', textHash: 'prufa', userEmail: SEED_ADMIN, ip: null },
    )
    expect(finished.status).toBe('done')
    const after = await cards()
    expect(after.live).toHaveLength(1)
    expect(after.primary).toEqual(after.live)
  })

  it('tells the provider to forget the card, only once it is removed here', async () => {
    const forget = vi.fn(async () => {
      expect((await cards()).live).toEqual([PRIMARY])
    })
    const args = { clientId: 1, actor: SEED_ADMIN, gateway: { forget } }
    expect(await removeCard(drizzle(db.d1), { ...args, cardId: PRIMARY })).toBe('primary')
    expect(forget).not.toHaveBeenCalled()
    expect(await removeCard(drizzle(db.d1), { ...args, cardId: BACKUP })).toBe('done')
    expect(forget).toHaveBeenCalledExactlyOnceWith({ providerId: 'pm_prufa_2', customerId: null })
  })

  it('stays removed when the provider cannot be told', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const forget = () => Promise.reject(new Error('no answer'))
    const args = { clientId: 1, actor: SEED_ADMIN, gateway: { forget } }
    expect(await removeCard(drizzle(db.d1), { ...args, cardId: BACKUP })).toBe('done')
    expect((await cards()).live).toEqual([PRIMARY])
    expect(warn).toHaveBeenCalledWith('card-forget', 'no answer')
    warn.mockRestore()
  })
})
