import { sign } from 'hono/jwt'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { app as siteApp } from '../app'
import { testDatabase } from '../test/d1'
import { adminApp } from './app'
import type { ClientPage, ClientRow, LogPage, Overview } from './contract'
import { type AdminSeed, seedAdminSql } from './seed'

const TEAM = 'team.cloudflareaccess.test'
const AUD = 'super-admin-aud'
const TODAY = '2030-03-15'
const EMAIL = 'norduo@example.com'

let db: Awaited<ReturnType<typeof testDatabase>>

async function keyPair() {
  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  )
  return {
    publicJwk: await crypto.subtle.exportKey('jwk', pair.publicKey),
    privateJwk: await crypto.subtle.exportKey('jwk', pair.privateKey),
  }
}

let trusted: Awaited<ReturnType<typeof keyPair>>
let attacker: Awaited<ReturnType<typeof keyPair>>

/** A token as Access signs it, valid for ten minutes on the same clock the check reads. */
function token(claims: Record<string, unknown> = {}, key = trusted.privateJwk) {
  const now = Math.floor(Date.now() / 1000)
  return sign(
    {
      iss: `https://${TEAM}`,
      aud: [AUD],
      email: EMAIL,
      iat: now,
      exp: now + 600,
      ...claims,
    },
    { ...key, kid: 'k1' },
    'RS256',
  )
}

const env = () => ({ DB: db.d1, ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD })

async function get(path: string, jwt?: string, bindings: object = env()) {
  return adminApp.request(
    path,
    { headers: jwt ? { 'cf-access-jwt-assertion': jwt } : {} },
    bindings,
  )
}

/** In one batch: a statement at a time is too slow for this many. */
async function seed(variant: AdminSeed) {
  const statements = seedAdminSql(variant, TODAY).split('\n').filter(Boolean)
  await db.d1.batch(statements.map((s) => db.d1.prepare(s)))
}

beforeAll(async () => {
  db = await testDatabase()
  trusted = await keyPair()
  attacker = await keyPair()
  await seed('clients')
  // Starting Miniflare can take far longer than the default on a busy machine.
}, 60_000)
afterAll(async () => {
  await db.dispose()
})
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(`${TODAY}T12:00:00Z`))
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input)
    return Promise.resolve(
      url === `https://${TEAM}/cdn-cgi/access/certs`
        ? Response.json({ keys: [{ ...trusted.publicJwk, kid: 'k1', alg: 'RS256', use: 'sig' }] })
        : new Response('', { status: 404 }),
    )
  })
  return () => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  }
})

/** Every route the super admin has, from the app itself, so a new one is checked too. */
const ROUTES = [...new Set(adminApp.routes.filter((r) => r.path !== '/*').map((r) => r.path))].map(
  (path) => path.replace(':id', '1'),
)

describe('Cloudflare Access on every super admin route', () => {
  it('knows the routes', () => {
    expect(ROUTES).toEqual([
      '/admin/me',
      '/admin/overview',
      '/admin/clients/1',
      '/admin/clients/1/log',
    ])
  })

  const refused: [string, () => Promise<string | undefined>][] = [
    ['no token', () => Promise.resolve(undefined)],
    ['a header that is no token', () => Promise.resolve('not.a.jwt')],
    ['a signature Access did not make', () => token({}, attacker.privateJwk)],
    ['another issuer', () => token({ iss: 'https://other.cloudflareaccess.test' })],
    // What every Vefstjórn user holds: a genuine token of the same team, for a site's app.
    ['another application', () => token({ aud: ['a-site-aud'] })],
    ['an expired token', () => token({ iat: 1_000_000, exp: 1_000_600 })],
    ['a token without an address', () => token({ email: undefined })],
  ]

  it.each(refused)('refuses %s', async (_, jwt) => {
    const sent = await jwt()
    for (const path of ROUTES) {
      const res = await get(path, sent)
      expect(res.status, path).toBe(401)
      expect(await res.json(), path).toEqual({ error: 'Unauthorized' })
    }
  })

  const unset: [string, object][] = [
    ['both settings', {}],
    ['the team domain', { ACCESS_AUD: AUD }],
    ['the audience', { ACCESS_TEAM_DOMAIN: TEAM }],
    ['both, as empty strings', { ACCESS_TEAM_DOMAIN: '', ACCESS_AUD: '' }],
  ]

  it.each(unset)('refuses a good token without %s', async (_, settings) => {
    const jwt = await token()
    for (const path of ROUTES) {
      expect((await get(path, jwt, { DB: db.d1, ...settings })).status, path).toBe(503)
    }
  })

  it('lets a good token through, and says who it is', async () => {
    const jwt = await token()
    for (const path of ROUTES) expect((await get(path, jwt)).status, path).toBe(200)
    const res = await get('/admin/me', jwt)
    expect(await res.json()).toEqual({ email: EMAIL })
    expect(res.headers.get('cache-control')).toBe('no-store')
  })

  it('asks for a token on a path that does not exist too', async () => {
    expect((await get('/admin/nothing')).status).toBe(401)
  })

  it('is not among the routes a site can reach', async () => {
    for (const path of ROUTES) {
      const res = await siteApp.request(path, {}, { DB: db.d1 })
      expect(res.status, path).toBe(404)
    }
  })
})

async function read<T>(path: string): Promise<T> {
  const res = await get(path, await token())
  expect(res.status, path).toBe(200)
  return res.json()
}

const overview = () => read<Overview>('/admin/overview')
const clientPage = (id: number) => read<ClientPage>(`/admin/clients/${String(id)}`)

describe('GET /admin/overview', () => {
  beforeAll(async () => {
    await seed('clients')
  })

  it('gives each client the one status that applies first', async () => {
    const statuses = Object.fromEntries((await overview()).clients.map((c) => [c.site, c.status]))
    expect(statuses).toEqual({
      tomatur: 'active',
      rofa: 'failed',
      kal: 'failed',
      gulrot: 'locked',
      naepa: 'locked',
      laukur: 'cancelled',
      paprika: 'noCard',
      agurka: 'paused',
      blomkal: 'ended',
      selleri: 'active',
      spinat: 'processing',
      steinselja: 'active',
    })
  })

  it('keeps a locked client tagged locked once its subscription has ended too', async () => {
    await db.d1
      .prepare(`update subscriptions set ended_on = '2030-03-01' where client_id = 4`)
      .run()
    const { clients: rows } = await overview()
    expect(rows.find((c) => c.id === 4)?.status).toBe('locked')
    await seed('clients')
  })

  it('lists failed payments, locks, missing cards and expiring cards', async () => {
    const { attention } = await overview()
    expect(attention.map((a) => [a.clientId, a.kind])).toEqual([
      [4, 'locked'],
      [5, 'locked'],
      [2, 'failed'],
      [3, 'failed'],
      [7, 'noCard'],
      [10, 'expiring'],
    ])
    expect(attention[0]).toMatchObject({ byHand: false })
    expect(attention[1]).toMatchObject({ byHand: true, failedSince: null })
    expect(attention[2]).toMatchObject({ tries: 1, nextTryOn: '2030-03-17', lockOn: '2030-04-14' })
    expect(attention[3]).toMatchObject({ tries: 3, nextTryOn: null })
    expect(attention[4]).toMatchObject({ invited: true })
    expect(attention[5]).toMatchObject({ expired: false, expMonth: 3, expYear: 2030 })
  })

  it('totals the month, the active subscriptions and the year', async () => {
    const data = await overview()
    const prices = (status: ClientRow['status']) =>
      data.clients.filter((c) => c.status === status).map((c) => c.perMonthOre ?? 0)
    // Active: monthly, yearly (10% off) and half-yearly (5% off). A charge on its way changes
    // nothing about a subscription; the cancelled one pays until it ends.
    expect(prices('active')).toEqual([40_000, 36_000, 38_000])
    expect(prices('processing')).toEqual([40_000])
    expect(data.mrrOre).toBe(40_000 + 36_000 + 38_000 + 40_000 + 40_000)
    expect(data.activeClients).toBe(4)
    expect(data.year).toBe(2030)
    // Invoices issued in 2030, the credit note taken off, and the bill sent outside.
    expect(data.turnoverOre - data.subscriptionIncomeOre).toBe(250_000)
    const invoiced = await db.d1
      .prepare(
        `select sum(case kind when 'credit_note' then -amount_ore else amount_ore end) as total from invoices where issued_on like '2030-%'`,
      )
      .first<{ total: number }>()
    expect(data.subscriptionIncomeOre).toBe(invoiced?.total)
    expect(data.yearlyLimitOre).toBe(5_000_000)
  })

  it('is empty without clients', async () => {
    await seed('empty')
    const data = await overview()
    expect(data.clients).toEqual([])
    expect(data.attention).toEqual([])
    expect([data.mrrOre, data.activeClients, data.turnoverOre]).toEqual([0, 0, 0])
    await seed('clients')
  })
})

describe('GET /admin/clients/:id', () => {
  beforeAll(async () => {
    await seed('clients')
  })

  it('shows cards, consents, the pending plan, discounts, credits, users and invoices', async () => {
    const page = await clientPage(1)
    expect(page.row).toMatchObject({ name: 'Tómatur ehf.', status: 'active' })
    expect(page.cards.map((c) => [c.last4, c.primary])).toEqual([
      ['1111', true],
      ['4444', false],
    ])
    expect(page.consents).toEqual([
      expect.objectContaining({ termsVersion: 'v1', brand: 'Visa', last4: '1111' }),
    ])
    expect(page.pendingPlanMonths).toBe(12)
    expect(page.discounts).toEqual([expect.objectContaining({ label: 'Prufuafsláttur' })])
    expect(page.credits).toEqual([expect.objectContaining({ amount: 7_500 })])
    expect(page.users.map((u) => [u.role, u.status])).toEqual([
      ['admin', 'active'],
      ['editor', 'invited'],
    ])
    const note = page.invoices.find((i) => i.reverses !== null)
    expect(note?.amount).toBe(-40_000)
    expect(page.invoices.map((i) => i.number)).toContain(note?.reverses)
    expect(page.payment?.date).toBe('2030-04-01')
  })

  it('shows what a cancellation said', async () => {
    const page = await clientPage(6)
    expect(page.cancel).toMatchObject({
      on: '2030-03-31',
      reason: 'Annað',
      note: 'Við hættum rekstri um áramótin.',
    })
    expect(page.payment).toBeNull()
  })

  it('shows what is owed and what happens next', async () => {
    const failed = await clientPage(2)
    expect(failed.payment?.total).toBe(40_000)
    expect(failed.dunning?.tries.map((t) => t.state)).toEqual(['failed', 'next', 'planned'])
    const locked = await clientPage(4)
    // The month the site was closed for and the new one.
    expect(locked.payment?.total).toBe(80_000)
    expect(locked.lockedByHand).toBe(false)
  })

  it('claims no tries or warning when we lock before the month is up', async () => {
    // Client 2 has had one try of three; the lock of a month after it has not come.
    await db.d1.prepare(`update subscriptions set locked_on = '${TODAY}' where client_id = 2`).run()
    expect(await clientPage(2)).toMatchObject({ lockedByHand: true, dunning: null })
    // A lock that followed the failed tries shows them.
    expect((await clientPage(4)).dunning?.tries).toHaveLength(3)
    await seed('clients')
  })

  it('keeps the lock on an ended subscription, with nothing left to pay or try', async () => {
    // Client 9 has ended; the lock was never lifted.
    await db.d1
      .prepare(`update subscriptions set locked_on = '2030-01-15' where client_id = 9`)
      .run()
    expect(await clientPage(9)).toMatchObject({
      row: { status: 'locked' },
      endedOn: '2030-02-28',
      contentKeptUntil: '2032-02-28',
      payment: null,
      dunning: null,
      attention: [],
    })
    await seed('clients')
  })

  it('shows a lock of ours, a scheduled price, a waiting charge and an ended subscription', async () => {
    expect(await clientPage(5)).toMatchObject({ lockedByHand: true, failedSince: null })
    expect((await clientPage(12)).pendingPrice).toEqual({ priceOre: 45_000, from: '2030-05-01' })
    expect((await clientPage(11)).pendingCharge).toMatchObject({ amountOre: 40_000 })
    expect(await clientPage(9)).toMatchObject({
      endedOn: '2030-02-28',
      contentKeptUntil: '2032-02-28',
    })
  })

  it('answers 404 for a client that is not there', async () => {
    const jwt = await token()
    for (const id of ['999', '0', 'abc', '1.5']) {
      expect((await get(`/admin/clients/${id}`, jwt)).status, id).toBe(404)
    }
  })

  it('pages the log, newest first', async () => {
    const first = (await clientPage(1)).log
    expect(first.total).toBe(25)
    expect(first.entries).toHaveLength(20)
    expect(first.entries[0]?.action).toBe('user.invited')
    const oldest = first.entries.at(-1)?.id
    const rest = await read<LogPage>(`/admin/clients/1/log?before=${String(oldest)}`)
    expect(rest.entries).toHaveLength(5)
    expect(rest.total).toBe(25)
    const ids = [...first.entries, ...rest.entries].map((e) => e.id)
    expect(ids).toEqual([...ids].sort((a, b) => b - a))
    expect(new Set(ids).size).toBe(25)
  })

  it('refuses a log request it cannot read', async () => {
    const jwt = await token()
    expect((await get('/admin/clients/1/log?before=x', jwt)).status).toBe(400)
  })
})
