import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { app, USER_HEADER } from '../app'
import type { Env } from '../env'
import { SEED_ADMIN, SEED_EDITOR, seedSql, type SeedState } from '../seed'
import { testDatabase } from '../test/d1'
import { payApp } from './app'

const TODAY = '2030-03-15'
const SITE = 'demo'
const RETURN_TO = 'https://site.example/vefstjorn/subscription'
const GOOD_CARD = '4242 4242 4242 4242'

let db: Awaited<ReturnType<typeof testDatabase>>
let env: Env

beforeAll(async () => {
  db = await testDatabase()
  env = { DB: db.d1, LINK_SECRET: 'test-secret', GATEWAY: 'fake' }
})
afterAll(async () => {
  await db.dispose()
})

const seed = (state: SeedState) => db.run(seedSql(state, SITE, TODAY).split('\n'))

async function mint(user = SEED_ADMIN, e: Env = env) {
  const res = await app.request(
    `/sites/${SITE}/card-link`,
    {
      method: 'POST',
      headers: { [USER_HEADER]: user, 'content-type': 'application/json' },
      body: JSON.stringify({ returnTo: RETURN_TO }),
    },
    e,
  )
  return res
}

/** A fresh link for the administrator: the token in its address. */
async function token(): Promise<string> {
  const res = await mint()
  expect(res.status).toBe(200)
  const { path } = await res.json<{ base: string | null; path: string }>()
  return new URL(path, 'https://pay.example').searchParams.get('t') ?? ''
}

const pay = (path: string, init?: RequestInit, e: Env = env) => payApp.request(path, init, e)

const post = (path: string, body: unknown) =>
  pay(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

/** What the fake card field does: it asks the fake provider to confirm the session. */
async function confirm(session: string, number: string, extra: Record<string, unknown> = {}) {
  const res = await post('/fake-revolut/confirm', {
    session,
    number,
    expiry: '12/45',
    cvc: '123',
    ...extra,
  })
  return { status: res.status, body: await res.json<Record<string, string>>() }
}

interface Tried {
  complete: { status: string; reason?: string; next?: string }
  completeStatus: number
}

/** One whole try, as the page's script runs it. */
async function tryCard(
  t: string,
  number: string,
  { primary = true, consent = true }: { primary?: boolean; consent?: boolean } = {},
): Promise<Tried | { startStatus: number }> {
  const start = await post('/card/start', await startBody(t, primary, consent))
  if (start.status !== 200) return { startStatus: start.status }
  const { session } = await start.json<{ session: string }>()
  const answer = await confirm(session, number)
  const complete = await post('/card/complete', { t, handle: answer.body.handle, consent, primary })
  return { complete: await complete.json(), completeStatus: complete.status }
}

/**
 * What the page's script sends to start a try: the link, the consent and the primary box, and
 * whether the page, as drawn now, says it will charge the card.
 */
async function startBody(t: string, primary = true, consent = true) {
  const page = await (await pay(`/card?t=${t}`)).text()
  return { t, consent, primary, paying: primary && page.includes('"chargeNow":true') }
}

/** What the page's script does first: asks to start a try, and gets the provider's session. */
async function startTry(t: string, primary = true) {
  const res = await post('/card/start', await startBody(t, primary))
  expect(res.status).toBe(200)
  return await res.json<{ session: string; charging: boolean; hold: string | null }>()
}

const rows = async (table: string) => (await db.d1.prepare(`select * from ${table}`).all()).results

const one = async (sql: string) => await db.d1.prepare(sql).first()

beforeEach(async () => {
  await seed('noCard')
})

describe('the link', () => {
  it('is made for administrators only, and only with a provider', async () => {
    expect((await mint(SEED_EDITOR)).status).toBe(403)
    expect((await mint('stranger@example.com')).status).toBe(403)
    expect((await mint(SEED_ADMIN, { DB: db.d1 })).status).toBe(503)
    expect((await mint(SEED_ADMIN, { ...env, GATEWAY: undefined })).status).toBe(503)
    expect(await rows('card_links')).toHaveLength(0)
  })

  it('takes a return address only if it is an http(s) URL', async () => {
    for (const returnTo of ['javascript:alert(1)', 'not a url', '']) {
      const res = await app.request(
        `/sites/${SITE}/card-link`,
        {
          method: 'POST',
          headers: { [USER_HEADER]: SEED_ADMIN, 'content-type': 'application/json' },
          body: JSON.stringify({ returnTo }),
        },
        env,
      )
      expect(res.status, returnTo).toBe(400)
    }
  })

  it('opens the card form, which asks for the consent and shows the fake provider marker', async () => {
    const res = await pay(`/card?t=${await token()}`)
    expect(res.status).toBe(200)
    const page = await res.text()
    expect(page).toContain('Prufufyrirtækið ehf.')
    expect(page).toContain('id="agree"')
    expect(page).toContain('Prófunarumhverfi')
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    expect(res.headers.get('referrer-policy')).toBe('no-referrer')
  })

  it('refuses a tampered link and says nothing about the client', async () => {
    const real = await token()
    const [body, signature] = real.split('.')
    const forged = [`${body}x`, signature].join('.')
    for (const bad of [forged, `${body}.${signature?.slice(1)}a`, 'nonsense', '', `${body}.`]) {
      const res = await pay(`/card?t=${bad}`)
      expect(res.status, bad).toBe(400)
      const page = await res.text()
      expect(page).toContain('Hlekkurinn er ógildur')
      expect(page).not.toContain('Prufufyrirtækið')
      expect(page).not.toContain(RETURN_TO)
    }
  })

  it('refuses a link signed with another secret', async () => {
    const t = await token()
    expect((await pay(`/card?t=${t}`, undefined, { ...env, LINK_SECRET: 'other' })).status).toBe(
      400,
    )
  })

  it('refuses an expired link but names the way back', async () => {
    const { makeLink, LINK_TTL_MS } = await import('../card-link')
    const { drizzle } = await import('drizzle-orm/d1')
    const old = new Date(Date.now() - LINK_TTL_MS - 1000)
    const t = await makeLink(
      drizzle(db.d1),
      'test-secret',
      { clientId: 1, email: SEED_ADMIN, returnTo: RETURN_TO },
      old,
    )
    const res = await pay(`/card?t=${t}`)
    expect(res.status).toBe(410)
    const page = await res.text()
    expect(page).toContain('Hlekkurinn er útrunninn')
    expect(page).toContain(RETURN_TO)
    // The page that is open while it runs out can't start a try either.
    expect((await post('/card/start', await startBody(t))).status).toBe(410)
  })

  it('has no page without a provider', async () => {
    const t = await token()
    expect((await pay(`/card?t=${t}`, undefined, { ...env, GATEWAY: undefined })).status).toBe(503)
    expect((await pay(`/card?t=${t}`, undefined, { DB: db.d1 })).status).toBe(503)
  })
})

describe('what the public side answers', () => {
  it("has none of Áskrift's private routes", async () => {
    await seed('active')
    for (const path of [
      `/sites/${SITE}/billing`,
      `/sites/${SITE}/seen`,
      `/sites/${SITE}/card-link`,
    ]) {
      for (const method of ['GET', 'POST']) {
        const res = await pay(path, { method, headers: { [USER_HEADER]: SEED_ADMIN } })
        expect(res.status, `${method} ${path}`).toBe(404)
      }
    }
  })

  it('has no fake provider unless GATEWAY names it', async () => {
    const res = await pay('/fake-revolut/widget.js', undefined, { ...env, GATEWAY: undefined })
    expect(res.status).toBe(404)
    expect((await pay('/fake-revolut/widget.js')).status).toBe(200)
  })

  it('fails the fake card field to load on request, to show that state', async () => {
    expect((await pay('/fake-revolut/widget.js?fake=fail')).status).toBe(404)
    expect((await pay('/fake-revolut/confirm', { method: 'POST' })).status).toBe(400)
  })

  it('serves every terms version, the current one at /skilmalar', async () => {
    const current = await pay('/skilmalar')
    expect(current.status).toBe(200)
    expect(await current.text()).toContain('Útgáfa v1')
    expect((await pay('/skilmalar/v1')).status).toBe(200)
    expect((await pay('/skilmalar/v99')).status).toBe(404)
  })
})

describe('saving a card', () => {
  it('needs the consent, in the browser and on the server', async () => {
    const t = await token()
    expect(await tryCard(t, GOOD_CARD, { consent: false })).toEqual({ startStatus: 400 })
    expect(await rows('payment_methods')).toHaveLength(0)
    expect(await rows('consents')).toHaveLength(0)
  })

  it('stores the card and the consent once, uses the link up and takes nothing', async () => {
    const t = await token()
    const tried = (await tryCard(t, GOOD_CARD)) as Tried
    expect(tried.complete.status).toBe('done')

    const [card] = await rows('payment_methods')
    expect(card).toMatchObject({ brand: 'Visa', last4: '4242', is_primary: 1 })
    expect(JSON.stringify(card)).not.toContain('4242424242424242')

    const [consent] = await rows('consents')
    expect(consent).toMatchObject({
      terms_version: 'v1',
      user_email: SEED_ADMIN,
      payment_method_id: card?.id,
    })
    expect(String(consent?.text_hash)).toMatch(/^[0-9a-f]{64}$/)
    expect(await rows('charges')).toHaveLength(0)

    // The link is gone, for the page and for a second save.
    expect((await pay(`/card?t=${t}`)).status).toBe(410)
    expect((await tryCard(t, '5555 5555 5555 4444')) as { startStatus: number }).toEqual({
      startStatus: 410,
    })
    expect(await rows('payment_methods')).toHaveLength(1)

    // The page after it says so and goes back to Áskrift with a code.
    const next = tried.complete.next ?? ''
    const done = await pay(`/${next}`)
    expect(done.status).toBe(200)
    const page = await done.text()
    expect(page).toContain('Kort vistað')
    expect(page).toContain('Visa •••• 4242 er nú aðalkort')
    expect(page).toContain(`${RETURN_TO}?card=saved`)
  })

  it('keeps a declined card out, and the link works for another try', async () => {
    const t = await token()
    for (const [number, reason] of [
      ['4000 0000 0000 0002', 'declined'],
      ['4000 0000 0000 9995', 'funds'],
      ['4000 0000 0000 0069', 'expired'],
    ] as const) {
      const tried = (await tryCard(t, number)) as Tried
      expect(tried.complete).toEqual({ status: 'retry', reason })
    }
    expect(await rows('payment_methods')).toHaveLength(0)
    expect(await rows('consents')).toHaveLength(0)
    expect(((await tryCard(t, GOOD_CARD)) as Tried).complete.status).toBe('done')
  })

  it('asks for the bank, and a cancelled confirmation stores nothing', async () => {
    const t = await token()
    const start = await post('/card/start', await startBody(t))
    const { session } = await start.json<{ session: string }>()
    expect((await confirm(session, '4000 0000 0000 3220')).body.status).toBe('challenge')
    const cancelled = await confirm(session, '4000 0000 0000 3220', { bank: 'cancel' })
    const result = await post('/card/complete', {
      t,
      handle: cancelled.body.handle,
      consent: true,
      primary: true,
    })
    expect(await result.json()).toEqual({ status: 'retry', reason: 'cancelled' })
    expect(await rows('payment_methods')).toHaveLength(0)

    const approved = await confirm(session, '4000 0000 0000 3220', { bank: 'approve' })
    const ok = await post('/card/complete', {
      t,
      handle: approved.body.handle,
      consent: true,
      primary: true,
    })
    expect((await ok.json<{ status: string }>()).status).toBe('done')
  })

  it('tells the card field what is wrong with what was typed', async () => {
    const t = await token()
    const { session } = await (
      await post('/card/start', await startBody(t))
    ).json<{ session: string }>()
    expect((await confirm(session, '4242 4242 42')).body).toEqual({
      status: 'invalid',
      field: 'number',
    })
    const badExpiry = await post('/fake-revolut/confirm', {
      session,
      number: GOOD_CARD,
      expiry: '01/20',
      cvc: '123',
    })
    expect(await badExpiry.json()).toEqual({ status: 'invalid', field: 'expiry' })
    const badCvc = await post('/fake-revolut/confirm', {
      session,
      number: GOOD_CARD,
      expiry: '12/45',
      cvc: '12',
    })
    expect(await badCvc.json()).toEqual({ status: 'invalid', field: 'cvc' })
  })

  it('refuses an answer that is not for this try, or is made up', async () => {
    const t = await token()
    expect((await post('/card/complete', { t, handle: 'made-up', consent: true })).status).toBe(400)

    // An answer to another link's try is not accepted either.
    const other = await token()
    const { session } = await (
      await post('/card/start', await startBody(other))
    ).json<{ session: string }>()
    const { body } = await confirm(session, GOOD_CARD)
    const res = await post('/card/complete', {
      t,
      handle: body.handle,
      consent: true,
      primary: true,
    })
    expect(res.status).toBe(409)
    expect(await rows('payment_methods')).toHaveLength(0)
  })

  it('stores a repeated answer once', async () => {
    const t = await token()
    const { session } = await (
      await post('/card/start', await startBody(t))
    ).json<{ session: string }>()
    const { body } = await confirm(session, GOOD_CARD)
    const again = () =>
      post('/card/complete', { t, handle: body.handle, consent: true, primary: true })
    const results = await Promise.all([again(), again()])
    // The one that lost the race is refused, whether it saw the link used or lost the claim.
    expect(results.map((r) => r.status).sort()).toEqual([200, 409])
    expect(await rows('payment_methods')).toHaveLength(1)
    expect(await rows('consents')).toHaveLength(1)
  })

  it('makes a second card the primary one unless the box is unticked', async () => {
    await seed('active')
    const first = (await tryCard(await token(), '5555 5555 5555 4444')) as Tried
    expect(first.complete.status).toBe('done')
    let methods = await rows('payment_methods')
    expect(methods.filter((m) => m.is_primary === 1).map((m) => m.last4)).toEqual(['4444'])

    const second = (await tryCard(await token(), '4000 0000 0000 1111', {
      primary: false,
    })) as Tried
    expect(second.complete.status).toBe('done')
    methods = await rows('payment_methods')
    expect(methods).toHaveLength(4)
    expect(methods.filter((m) => m.is_primary === 1).map((m) => m.last4)).toEqual(['4444'])
    // Nothing is charged: only the seed's three paid months are there.
    expect(await rows('charges')).toHaveLength(3)
  })
})

describe('money owed', () => {
  it('charges at once when the new card is primary, and settles the debt', async () => {
    await seed('failed1')
    const t = await token()
    const page = await (await pay(`/card?t=${t}`)).text()
    expect(page).toContain('Ógreidd greiðsla')
    expect(page).toContain('Vista kort og greiða 500 DKK')

    const tried = (await tryCard(t, GOOD_CARD)) as Tried
    expect(tried.complete.status).toBe('done')

    const charge = await one("select * from charges where id = 'prufa_charge_failed'")
    expect(charge).toMatchObject({ status: 'succeeded', amount_ore: 50_000 })
    expect(String(charge?.provider_order_id)).toMatch(/^fake_order_/)
    const sub = await one('select * from subscriptions')
    expect(sub).toMatchObject({ failed_since: null, failed_tries: 0 })

    const done = await (await pay(`/${tried.complete.next}`)).text()
    expect(done).toContain('Greitt og vistað')
    expect(done).toContain('500 DKK')
    expect(done).toContain('≈ 10.000 ISK')
    expect(done).toContain(`${RETURN_TO}?card=paid`)
    // Nothing promises a receipt: sending one is not built yet.
    expect(done).not.toContain('Kvittun')
  })

  it('does not charge a backup card, and the debt stays', async () => {
    await seed('failed1')
    const t = await token()
    const tried = (await tryCard(t, GOOD_CARD, { primary: false })) as Tried
    expect(tried.complete.status).toBe('done')
    // The seed has two cards, so the new one is a backup and the primary is still Visa 1111.
    const methods = await rows('payment_methods')
    expect(methods.filter((m) => m.is_primary === 1).map((m) => m.last4)).toEqual(['1111'])
    expect(await one("select status from charges where id = 'prufa_charge_failed'")).toEqual({
      status: 'failed',
    })
    const done = await (await pay(`/${tried.complete.next}`)).text()
    expect(done).toContain('Varakort vistað')
    expect(done).toContain('Ógreidda upphæðin, 500 DKK, stendur enn.')
  })

  it('keeps a card the provider saved although the payment failed, as the primary', async () => {
    await seed('failed1')
    const t = await token()
    const tried = (await tryCard(t, '4000 0000 0000 0341', { primary: false })) as Tried
    // Unticking the box means nothing was asked of the card, so it is stored and not charged.
    expect(tried.complete.status).toBe('done')

    await seed('failed1')
    const t2 = await token()
    const paid = (await tryCard(t2, '4000 0000 0000 0341')) as Tried
    expect(paid.complete.status).toBe('done')
    expect(await one("select status from charges where id = 'prufa_charge_failed'")).toEqual({
      status: 'failed',
    })
    const primary = await rows('payment_methods')
    expect(primary.filter((m) => m.is_primary === 1).map((m) => m.last4)).toEqual(['0341'])
    const done = await (await pay(`/${paid.complete.next}`)).text()
    expect(done).toContain('Kortið var vistað en greiðslan mistókst')
    expect(done).not.toContain('refresh')
  })

  it('releases the debt for another try after a decline', async () => {
    await seed('failed1')
    const t = await token()
    expect(((await tryCard(t, '4000 0000 0000 0002')) as Tried).complete).toEqual({
      status: 'retry',
      reason: 'declined',
    })
    expect(await one("select status from charges where id = 'prufa_charge_failed'")).toEqual({
      status: 'failed',
    })
    expect(((await tryCard(t, GOOD_CARD)) as Tried).complete.status).toBe('done')
    expect(await one("select status from charges where id = 'prufa_charge_failed'")).toMatchObject({
      status: 'succeeded',
    })
  })

  it('takes the debt once: a second try meanwhile is refused', async () => {
    await seed('failed1')
    const t = await token()
    const first = await post('/card/start', await startBody(t))
    expect(first.status).toBe(200)
    expect((await first.json<{ charging: boolean }>()).charging).toBe(true)
    expect(await one("select status from charges where id = 'prufa_charge_failed'")).toEqual({
      status: 'pending',
    })

    // Another tab on a fresh link: the debt is with the bank, so no second charge.
    const t2 = await token()
    const second = await post('/card/start', await startBody(t2))
    expect(second.status).toBe(200)
    expect((await second.json<{ charging: boolean }>()).charging).toBe(false)
    const page = await (await pay(`/card?t=${t2}`)).text()
    expect(page).toContain('Greiðsla á 500 DKK er þegar í vinnslu')
  })

  it('takes no money on a page that said none would be taken, and the retry pays', async () => {
    await seed('failed1')
    // Tab A holds the debt, and tab B is drawn meanwhile: its page says the amount is with the bank.
    const a = await token()
    const startedA = await startTry(a)
    expect(startedA.charging).toBe(true)
    const b = await token()
    const drawnB = await startBody(b)
    expect(drawnB.paying).toBe(false)

    // Tab A is declined, which gives the debt back.
    const answer = await confirm(startedA.session, '4000 0000 0000 0002')
    const declined = await post('/card/complete', {
      t: a,
      handle: answer.body.handle,
      consent: true,
      primary: true,
    })
    expect((await declined.json<{ status: string }>()).status).toBe('retry')
    expect(await one("select status from charges where id = 'prufa_charge_failed'")).toEqual({
      status: 'failed',
    })

    // Tab B submits what its page showed: a card check. It would charge, so it is refused before
    // anything is held or asked of the provider.
    const stale = await post('/card/start', drawnB)
    expect(stale.status).toBe(409)
    expect(await stale.json()).toEqual({ error: 'changed' })
    expect(
      await one("select status, try_id from charges where id = 'prufa_charge_failed'"),
    ).toEqual({
      status: 'failed',
      try_id: null,
    })

    // The page loads again with the pay wording, and the try that follows takes the debt.
    const page = await (await pay(`/card?t=${b}`)).text()
    expect(page).toContain('Vista kort og greiða 500 DKK')
    const tried = (await tryCard(b, GOOD_CARD)) as Tried
    expect(tried.complete.status).toBe('done')
    expect(await one("select status from charges where id = 'prufa_charge_failed'")).toEqual({
      status: 'succeeded',
    })
  })

  it('does not hold a debt on a page that said it would pay, once another try has it', async () => {
    await seed('failed1')
    // Tab B is drawn while the debt is free: its page says the card will be charged.
    const b = await token()
    const drawnB = await startBody(b)
    expect(drawnB.paying).toBe(true)

    // Tab A takes the debt meanwhile.
    const startedA = await startTry(await token())
    expect(startedA.charging).toBe(true)
    const held = await one("select status, try_id from charges where id = 'prufa_charge_failed'")

    // Tab B would take no money now, but its page said it would pay: refused, and A's hold stays.
    const stale = await post('/card/start', drawnB)
    expect(stale.status).toBe(409)
    expect(await stale.json()).toEqual({ error: 'changed' })
    expect(
      await one("select status, try_id from charges where id = 'prufa_charge_failed'"),
    ).toEqual(held)
    const page = await (await pay(`/card?t=${b}`)).text()
    expect(page).toContain('Greiðsla á 500 DKK er þegar í vinnslu')
  })

  it('refuses a try that does not say what the page showed', async () => {
    await seed('failed1')
    const t = await token()
    const { paying: _shown, ...without } = await startBody(t)
    for (const body of [without, { ...without, paying: 'yes' }, { ...without, paying: null }]) {
      const refused = await post('/card/start', body)
      expect(refused.status).toBe(409)
      expect(await refused.json()).toEqual({ error: 'changed' })
    }
    expect(
      await one("select status, try_id from charges where id = 'prufa_charge_failed'"),
    ).toEqual({
      status: 'failed',
      try_id: null,
    })
  })

  it('shows a payment the bank has not answered, without storing the card', async () => {
    await seed('failed1')
    const t = await token()
    const tried = (await tryCard(t, '4000 0000 0000 1000')) as Tried
    const done = await (await pay(`/${tried.complete.next}`)).text()
    expect(done).toContain('Greiðslan er í vinnslu')
    expect(done).toContain('Ekki greiða aftur')
    expect(await one("select status from charges where id = 'prufa_charge_failed'")).toEqual({
      status: 'pending',
    })
    expect(await rows('consents')).toHaveLength(1) // only the seed's own
    // The link is not used up: the answer is still to come.
    expect((await pay(`/card?t=${t}`)).status).toBe(200)

    // The charge keeps the provider's order, so a new link doesn't free it.
    await db.run(["update card_links set expires_at = '2000-01-01T00:00:00.000Z'"])
    await token()
    expect(await one("select status from charges where id = 'prufa_charge_failed'")).toEqual({
      status: 'pending',
    })
  })

  it('frees a charge a try took and walked away from, once no link can finish it', async () => {
    await seed('failed1')
    const t = await token()
    expect((await post('/card/start', await startBody(t))).status).toBe(200)

    // The first link can still finish the try: a second link leaves the charge alone.
    await token()
    expect(await one("select status from charges where id = 'prufa_charge_failed'")).toEqual({
      status: 'pending',
    })

    await db.run(["update card_links set expires_at = '2000-01-01T00:00:00.000Z'"])
    const fresh = await token()
    expect(await one("select status from charges where id = 'prufa_charge_failed'")).toEqual({
      status: 'failed',
    })
    expect(((await tryCard(fresh, GOOD_CARD)) as Tried).complete.status).toBe('done')
  })

  it('is not held by a link made after the try began', async () => {
    await seed('failed1')
    const first = await token()
    expect((await post('/card/start', await startBody(first))).status).toBe(200)

    // A newer link, while the first can still finish the try: the hold stays.
    await token()
    expect(await one("select status from charges where id = 'prufa_charge_failed'")).toEqual({
      status: 'pending',
    })

    // The first link runs out. The newer one never started the try, so it holds nothing.
    await db.run([
      "update card_links set expires_at = '2000-01-01T00:00:00.000Z' where id = (select id from card_links order by created_at limit 1)",
    ])
    await token()
    expect(await one("select status from charges where id = 'prufa_charge_failed'")).toEqual({
      status: 'failed',
    })
  })

  it('takes the debt again after the card field turned the card down', async () => {
    await seed('failed1')
    const t = await token()
    const first = await startTry(t)
    expect(first.charging).toBe(true)

    // The field said invalid (a short CVC): the page gives the hold back and starts again.
    expect((await post('/card/release', { t, hold: first.hold })).status).toBe(200)
    expect(await one("select status from charges where id = 'prufa_charge_failed'")).toEqual({
      status: 'failed',
    })
    const tried = (await tryCard(t, GOOD_CARD)) as Tried
    expect(tried.complete.status).toBe('done')
    expect(await one("select status from charges where id = 'prufa_charge_failed'")).toMatchObject({
      status: 'succeeded',
    })
  })

  it("does not let another tab's try give back a hold it did not take", async () => {
    await seed('failed1')
    const a = await token()
    const b = await token()

    // A takes the debt and is being confirmed at the provider.
    const tryA = await startTry(a)
    expect(tryA.charging).toBe(true)

    // B only gets a check, and its field says invalid: it has no hold to give back, and sending
    // A's link, B's own id or a made-up one frees nothing.
    const tryB = await startTry(b)
    expect(tryB.charging).toBe(false)
    expect(tryB.hold).toBeNull()
    for (const sent of [{ t: b }, { t: b, hold: tryB.hold }, { t: b, hold: 'made-up' }]) {
      expect((await post('/card/release', sent)).status).toBe(200)
    }
    expect(await one("select status from charges where id = 'prufa_charge_failed'")).toEqual({
      status: 'pending',
    })

    // A's own release still frees it.
    expect((await post('/card/release', { t: a, hold: tryA.hold })).status).toBe(200)
    expect(await one("select status from charges where id = 'prufa_charge_failed'")).toEqual({
      status: 'failed',
    })
  })

  it('does not let a late release from an earlier try free a later try on the same link', async () => {
    await seed('failed1')
    const t = await token()
    const first = await startTry(t)
    expect((await post('/card/release', { t, hold: first.hold })).status).toBe(200)

    // The same link tries again and takes the hold under a new id.
    const second = await startTry(t)
    expect(second.charging).toBe(true)
    expect(second.hold).not.toBe(first.hold)

    // The first try's release arrives again, late: it names the old id, so the hold stays.
    expect((await post('/card/release', { t, hold: first.hold })).status).toBe(200)
    expect(await one("select status from charges where id = 'prufa_charge_failed'")).toEqual({
      status: 'pending',
    })

    // The second try's own release still frees it.
    expect((await post('/card/release', { t, hold: second.hold })).status).toBe(200)
    expect(await one("select status from charges where id = 'prufa_charge_failed'")).toEqual({
      status: 'failed',
    })
  })

  it('gives back no hold the provider has taken over, and none for a link that is not ok', async () => {
    await seed('failed1')
    const t = await token()
    const started = await startTry(t)
    const { session } = started
    const answer = await confirm(session, '4000 0000 0000 1000')
    await post('/card/complete', { t, handle: answer.body.handle, consent: true, primary: true })

    expect((await post('/card/release', { t, hold: started.hold })).status).toBe(200)
    expect(await one("select status from charges where id = 'prufa_charge_failed'")).toEqual({
      status: 'pending',
    })
    expect((await post('/card/release', { t: 'nonsense', hold: started.hold })).status).toBe(400)
  })

  it('keeps the card primary that was charged, whatever the page sends when it finishes', async () => {
    await seed('failed1')
    const t = await token()
    const start = await post('/card/start', await startBody(t))
    const { session } = await start.json<{ session: string }>()
    const answer = await confirm(session, GOOD_CARD)
    const complete = await post('/card/complete', {
      t,
      handle: answer.body.handle,
      consent: true,
      primary: false,
    })
    expect((await complete.json<{ status: string }>()).status).toBe('done')
    const primary = (await rows('payment_methods')).filter((m) => m.is_primary === 1)
    expect(primary.map((m) => m.last4)).toEqual(['4242'])
  })

  it('takes a card the client removed earlier back as the same row', async () => {
    const first = (await tryCard(await token(), GOOD_CARD)) as Tried
    expect(first.complete.status).toBe('done')
    await db.run([
      "update payment_methods set removed_at = '2030-03-01T00:00:00.000Z', is_primary = 0",
    ])

    const again = (await tryCard(await token(), GOOD_CARD)) as Tried
    expect(again.complete.status).toBe('done')
    const cards = await rows('payment_methods')
    expect(cards).toHaveLength(1)
    expect(cards[0]).toMatchObject({ removed_at: null, is_primary: 1 })
  })

  it('does not charge a locked site: it saves the card and says what is still owed', async () => {
    await seed('locked')
    const t = await token()
    const page = await (await pay(`/card?t=${t}`)).text()
    expect(page).toContain('Til greiðslu til að opna vefinn')
    expect(page).toContain('1.000 DKK')
    expect(page).not.toContain('Vista kort og greiða')

    const tried = (await tryCard(t, GOOD_CARD)) as Tried
    expect(tried.complete.status).toBe('done')
    expect(await one("select status from charges where id = 'prufa_charge_failed'")).toEqual({
      status: 'failed',
    })
    expect(await one('select locked_on from subscriptions')).not.toEqual({ locked_on: null })
    const done = await (await pay(`/${tried.complete.next}`)).text()
    expect(done).toContain('vefurinn er lokaður þar til hún er greidd')
  })
})

describe('the pages after a try', () => {
  it('refuses a result page that was changed, or is not one', async () => {
    const t = await token()
    const tried = (await tryCard(t, GOOD_CARD)) as Tried
    const next = tried.complete.next ?? ''
    expect((await pay(`/${next}x`)).status).toBe(400)
    expect((await pay('/card/done?r=')).status).toBe(400)
  })

  it('names the way back on the pending and lost pages, for a signed link only', async () => {
    const t = await token()
    const lost = await pay(`/card/lost?t=${t}`)
    expect(lost.status).toBe(200)
    expect(await lost.text()).toContain('Sambandið rofnaði')
    const pending = await (await pay(`/card/pending?t=${t}`)).text()
    expect(pending).toContain(`${RETURN_TO}?card=pending`)
    expect((await pay('/card/lost?t=nonsense')).status).toBe(400)
  })
})
