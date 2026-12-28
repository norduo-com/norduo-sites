import type { InviteRenewal, InviteView, SeenAnswer, UserRole } from '@norduo/cms/subscription'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { adminApp } from '../admin/app'
import type { ClientPage, ClientUser } from '../admin/contract'
import { app as siteApp, type Env, USER_HEADER } from '../app'
import { emptySql, insert } from '../seed'
import { accessToken, AUD, certs, EMAIL, type KeyPair, keyPair, TEAM } from '../test/access'
import { testDatabase } from '../test/d1'
import { FAKE_ACCOUNT, FAKE_API, FAKE_TOKEN, fakeAccess } from '../test/fake-access'
import { expireInvites } from './users'

const NOW = '2030-03-15T12:00:00.000Z'
const day = (offset: number) => new Date(Date.parse(NOW) + offset * 86_400_000).toISOString()

/** Client 1 has one administrator who has signed in; client 2 the same, on its own site. */
const ADMIN = 'eigandi@example.com'
const OTHER_ADMIN = 'annar@example.com'
const NEW = 'nyr@example.com'

let db: Awaited<ReturnType<typeof testDatabase>>
let key: KeyPair
const access = fakeAccess()

interface Sent {
  from: { email: string; name: string }
  to: string
  subject: string
  html: string
  text: string
}
const outbox: Sent[] = []
let mailFails = false

const env = (extra: Partial<Env> = {}) => ({
  DB: db.d1,
  ACCESS_TEAM_DOMAIN: TEAM,
  ACCESS_AUD: AUD,
  CF_ACCOUNT_ID: FAKE_ACCOUNT,
  ACCESS_API_TOKEN: FAKE_TOKEN,
  EMAIL: {
    send: (message: Sent) => {
      if (mailFails) return Promise.reject(Object.assign(new Error('no'), { code: 'E_NO' }))
      outbox.push(message)
      return Promise.resolve({ messageId: 'm' })
    },
  } as unknown as SendEmail,
  ...extra,
})

const sql = async (statements: string[]) => {
  await db.d1.batch(statements.filter(Boolean).map((s) => db.d1.prepare(s)))
}

const all = async <T>(query: string) => (await db.d1.prepare(query).all<T>()).results

interface Person {
  client?: number
  email: string
  role?: UserRole
  status?: 'invited' | 'active'
  /** Days from now until the invite runs out. */
  expiresIn?: number
}

const person = ({ client = 1, email, role = 'admin', status = 'active', expiresIn }: Person) =>
  insert('client_users', {
    client_id: client,
    email,
    role,
    status,
    invited_at: status === 'invited' ? day((expiresIn ?? 30) - 30) : null,
    invite_expires_at: status === 'invited' ? day(expiresIn ?? 30) : null,
    created_at: day(-100),
  })

const userId = async (email: string, client = 1) =>
  (
    await all<{ id: number }>(
      `select id from client_users where client_id = ${String(client)} and email = '${email}'`,
    )
  )[0]?.id ?? 0

/** A request as the super admin's app passes it on. */
async function ask(method: string, path: string, body?: unknown, bindings: Env = env()) {
  const res = await adminApp.request(
    `/admin/clients/${path}`,
    {
      method,
      headers: {
        'cf-access-jwt-assertion': await accessToken(key.privateJwk),
        'content-type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
    bindings,
  )
  return { status: res.status, body: await res.json<Record<string, unknown>>() }
}

const invite = (email = NEW, role: UserRole = 'editor', client = 1, bindings?: Env) =>
  ask('POST', `${String(client)}/users`, { email, name: 'Nýr Notandi', role }, bindings)

const remove = async (email: string, client = 1, bindings?: Env) =>
  ask(
    'DELETE',
    `${String(client)}/users/${String(await userId(email, client))}`,
    undefined,
    bindings,
  )

const setRole = async (email: string, role: UserRole, client = 1) =>
  ask('PATCH', `${String(client)}/users/${String(await userId(email, client))}`, { role })

const users = async (client = 1) => {
  const res = await adminApp.request(
    `/admin/clients/${String(client)}`,
    { headers: { 'cf-access-jwt-assertion': await accessToken(key.privateJwk) } },
    env(),
  )
  return (await res.json<ClientPage>()).users
}

const userOf = async (email: string, client = 1): Promise<ClientUser | undefined> =>
  (await users(client)).find((u) => u.email === email)

const resend = async (email: string, inviteId?: number | null) => {
  const user = await userOf(email)
  return ask('POST', `1/users/${String(user?.id)}/resend`, {
    inviteId: inviteId === undefined ? (user?.inviteId ?? null) : inviteId,
  })
}

const log = () =>
  all<{ actor: string; action: string; detail: string }>(
    'select actor, action, detail from audit_log order by id',
  ).then((rows) =>
    rows.map((r) => ({ ...r, detail: JSON.parse(r.detail) as Record<string, unknown> })),
  )

/** The token in the link of the email at `index`, from the end if negative. */
const tokenIn = (index = -1) => /\/bod\/([0-9a-f]+)/.exec(outbox.at(index)?.text ?? '')?.[1] ?? ''

const view = async (token: string, site = 'demo') => {
  const res = await siteApp.request(`/sites/${site}/invites/${token}`, {}, env())
  return res.json<InviteView>()
}

const renew = async (token: string, site = 'demo') => {
  const res = await siteApp.request(
    `/sites/${site}/invites/${token}/renew`,
    { method: 'POST' },
    env(),
  )
  return res.json<InviteRenewal>()
}

const seen = async (email: string, site = 'demo') => {
  const res = await siteApp.request(
    `/sites/${site}/seen`,
    { method: 'POST', headers: { [USER_HEADER]: email } },
    env(),
  )
  return res.json<SeenAnswer>()
}

const later = (days: number) => vi.setSystemTime(new Date(day(days)))

beforeAll(async () => {
  db = await testDatabase()
  key = await keyPair()
  // Starting Miniflare can take far longer than the default on a busy machine.
}, 60_000)
afterAll(async () => {
  await db.dispose()
})

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(NOW))
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    if (request.url === `https://${TEAM}/cdn-cgi/access/certs`) return Promise.resolve(certs(key))
    if (request.url.startsWith(FAKE_API)) return access.fetch(request)
    return Promise.resolve(new Response('', { status: 404 }))
  })
  access.reset()
  outbox.length = 0
  mailFails = false
  await sql([
    ...emptySql(),
    ...[
      { id: 1, site: 'demo' },
      { id: 2, site: 'annad' },
    ].map(({ id, site }) =>
      insert('clients', {
        id,
        site_id: site,
        name: `Prufa ${String(id)} ehf.`,
        billing_email: `bokhald.${site}@example.com`,
        site_url: `https://${site}.example.com`,
        access_app_id: `app-${String(id)}`,
        access_policy_id: `policy-${String(id)}`,
        created_at: day(-100),
      }),
    ),
    ...[1, 2].map((id) =>
      insert('subscriptions', { client_id: id, monthly_price_ore: 40_000, created_at: day(-100) }),
    ),
    person({ email: ADMIN }),
    person({ client: 2, email: OTHER_ADMIN }),
  ])
  return () => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  }
})

describe('inviting', () => {
  it('opens Access, sends one email and logs it', async () => {
    expect(await invite()).toEqual({ status: 200, body: { ok: true } })

    expect(access.list('policy-1')).toEqual([ADMIN, NEW])
    expect(access.policy('policy-1')).toMatchObject({ session_duration: '24h', decision: 'allow' })
    expect(await userOf(NEW)).toMatchObject({
      name: 'Nýr Notandi',
      role: 'editor',
      status: 'invited',
      accessState: 'open',
      inviteSent: true,
      expired: false,
      inviteExpiresAt: day(30),
    })
    expect(await log()).toEqual([
      { actor: EMAIL, action: 'user.invited', detail: { email: NEW, role: 'editor' } },
    ])

    expect(outbox).toHaveLength(1)
    const [mail] = outbox
    expect(mail).toMatchObject({
      from: { email: 'vefstjorn@norduo.com', name: 'demo.example.com vefstjórn' },
      to: NEW,
      subject: 'Norduo bauð þér í vefstjórn demo.example.com',
    })
    // 14 April 2030 is a Sunday.
    expect(mail?.text).toContain('til sunnudagsins 14. apríl.')
    expect(mail?.html).toContain(`href="https://demo.example.com/bod/${tokenIn()}"`)
    expect(mail?.html).toContain('<strong>ritstjóra</strong>')
    expect(tokenIn()).toHaveLength(32)
    // Only the token's hash is kept.
    const [row] = await all<{ token_hash: string }>('select token_hash from invites')
    expect(row?.token_hash).toMatch(/^[0-9a-f]{64}$/)
    expect(JSON.stringify(await all('select * from invites'))).not.toContain(tokenIn())
  })

  it('takes the address in any case, and refuses one already on the list', async () => {
    expect((await invite('  NYR@Example.com ')).status).toBe(200)
    expect(await invite(NEW)).toEqual({ status: 409, body: { error: 'exists' } })
    expect(outbox).toHaveLength(1)
  })

  it('sends one email when the form is sent twice at once', async () => {
    const answers = await Promise.all([invite(), invite()])
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409])
    expect(outbox).toHaveLength(1)
    expect(await log()).toHaveLength(1)
  })

  it.each([
    ['the token', { ACCESS_API_TOKEN: undefined }],
    ['the account', { CF_ACCOUNT_ID: '' }],
    ['email', { EMAIL: undefined }],
  ])('changes nothing without %s', async (_, missing) => {
    expect(await invite(NEW, 'editor', 1, env(missing))).toEqual({
      status: 503,
      body: { error: 'not_configured' },
    })
    expect(await userOf(NEW)).toBeUndefined()
    expect(access.calls).toEqual([])
    expect(await log()).toEqual([])
  })

  it.each(['site_url', 'access_app_id', 'access_policy_id'])(
    'changes nothing for a client without %s',
    async (column) => {
      await sql([`update clients set ${column} = null where id = 1`])
      expect((await invite()).body).toEqual({ error: 'not_configured' })
      expect(await userOf(NEW)).toBeUndefined()
      expect(access.calls).toEqual([])
    },
  )

  it.each(['error', 'offline', 'lost'] as const)(
    'says so, and shows it, when writing the policy ends in "%s"',
    async (failure) => {
      access.fail((call) => (call.startsWith('PUT') ? failure : undefined))
      expect(await invite()).toEqual({ status: 502, body: { error: 'access_failed' } })
      expect(outbox).toEqual([])
      expect(await userOf(NEW)).toMatchObject({ accessState: 'opening', inviteSent: false })
      expect(await log()).toEqual([])

      // Sending again finishes the job.
      access.fail(() => undefined)
      expect((await resend(NEW)).status).toBe(200)
      expect(access.list('policy-1')).toEqual([ADMIN, NEW])
      expect(await userOf(NEW)).toMatchObject({ accessState: 'open', inviteSent: true })
      expect(outbox).toHaveLength(1)
    },
  )

  it('refuses when the application does not use the client’s policy', async () => {
    access.detach('app-1')
    expect((await invite()).body).toEqual({ error: 'not_configured' })
    expect(outbox).toEqual([])
    expect(await userOf(NEW)).toMatchObject({ accessState: 'opening' })
  })

  it.each([
    ['an address billing never had', [{ email: { email: 'ytri@example.com' } }]],
    ['a rule that is not an address', [{ email_domain: { domain: 'example.com' } }]],
  ])('leaves alone a policy with %s', async (_, include) => {
    access.policy('policy-1').include = include
    expect(await invite()).toEqual({ status: 502, body: { error: 'policy_not_ours' } })
    expect(access.policy('policy-1').include).toEqual(include)
    expect(outbox).toEqual([])
  })

  it('shows an email that did not go out, and sends it when asked again', async () => {
    mailFails = true
    expect(await invite()).toEqual({ status: 502, body: { error: 'send_failed' } })
    expect(await userOf(NEW)).toMatchObject({ accessState: 'open', inviteSent: false })
    expect(await all('select error from emails_sent')).toEqual([{ error: 'E_NO' }])

    mailFails = false
    expect((await resend(NEW)).status).toBe(200)
    expect(await userOf(NEW)).toMatchObject({ inviteSent: true })
    expect(outbox).toHaveLength(1)
  })

  it('refuses a body that is not an invite', async () => {
    for (const body of [{}, { email: 'x', name: null, role: 'editor' }, { email: NEW }]) {
      expect((await ask('POST', '1/users', body)).body).toEqual({ error: 'bad_request' })
    }
  })

  it('answers 404 for a client that does not exist', async () => {
    expect((await invite(NEW, 'editor', 99)).status).toBe(404)
  })
})

describe('sending again', () => {
  beforeEach(async () => {
    await invite()
  })

  it('sends a new link, stops the old one and logs it', async () => {
    const first = tokenIn()
    later(3)
    expect((await resend(NEW)).status).toBe(200)

    expect(outbox).toHaveLength(2)
    expect(tokenIn()).not.toBe(first)
    expect(await view(first)).toEqual({ state: 'invalid' })
    expect(await view(tokenIn())).toMatchObject({ state: 'valid', expiresAt: day(33) })
    expect((await log()).map((e) => e.action)).toEqual(['user.invited', 'user.invite_resent'])
  })

  it('sends one email when pressed twice', async () => {
    const id = (await userOf(NEW))?.inviteId
    const answers = await Promise.all([resend(NEW, id), resend(NEW, id)])
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409])
    expect(outbox).toHaveLength(2)
    // And again, later, from a page that still shows the first link.
    expect(await resend(NEW, id)).toEqual({ status: 409, body: { error: 'changed' } })
    expect(outbox).toHaveLength(2)
  })

  it('opens Access again for an invite that ran out', async () => {
    later(31)
    await invite('thridji@example.com')
    expect(access.list('policy-1')).not.toContain(NEW)
    expect((await resend(NEW)).status).toBe(200)
    expect(access.list('policy-1')).toContain(NEW)
    expect(await userOf(NEW)).toMatchObject({ expired: false })
  })

  it('leaves the old link working when the new one does not go out', async () => {
    const first = tokenIn()
    mailFails = true
    expect((await resend(NEW)).body).toEqual({ error: 'send_failed' })
    expect(await view(first)).toMatchObject({ state: 'valid' })
  })

  it('is not for someone who has signed in', async () => {
    await seen(NEW)
    expect((await resend(NEW)).body).toEqual({ error: 'changed' })
    expect(outbox).toHaveLength(1)
  })
})

describe('changing a role', () => {
  it('changes it and logs it, without touching Access', async () => {
    await sql([person({ email: NEW, role: 'editor' })])
    expect((await setRole(NEW, 'admin')).status).toBe(200)
    expect(await userOf(NEW)).toMatchObject({ role: 'admin' })
    expect(await log()).toEqual([
      {
        actor: EMAIL,
        action: 'user.role_changed',
        detail: { email: NEW, role: 'admin', from: 'editor' },
      },
    ])
    expect(access.calls).toEqual([])
  })

  it('carries over to the link not yet used', async () => {
    await invite(NEW, 'editor')
    await setRole(NEW, 'admin')
    expect(await view(tokenIn())).toMatchObject({ role: 'admin' })
  })

  it('does not demote the last administrator', async () => {
    expect(await setRole(ADMIN, 'editor')).toEqual({ status: 409, body: { error: 'last_admin' } })
    expect(await userOf(ADMIN)).toMatchObject({ role: 'admin' })
    expect(await log()).toEqual([])
  })

  it('does not demote the last one who has signed in for an invite', async () => {
    await sql([person({ email: NEW, status: 'invited' })])
    expect((await setRole(ADMIN, 'editor')).body).toEqual({ error: 'last_admin' })
    // The invited one can change, since someone who has signed in remains.
    expect((await setRole(NEW, 'editor')).status).toBe(200)
  })

  it('keeps one administrator when both are demoted at once', async () => {
    await sql([person({ email: NEW })])
    const answers = await Promise.all([setRole(ADMIN, 'editor'), setRole(NEW, 'editor')])
    expect(answers.map((a) => a.status).sort()).toEqual([200, 409])
    expect((await users()).filter((u) => u.role === 'admin')).toHaveLength(1)
  })
})

describe('removing', () => {
  beforeEach(async () => {
    await invite()
    access.calls.length = 0
  })

  it('takes the address off the list, ends the sessions and logs it', async () => {
    expect(await remove(NEW)).toEqual({ status: 200, body: { ok: true } })
    expect(access.list('policy-1')).toEqual([ADMIN])
    expect(access.revoked).toEqual(['app-1'])
    expect(await userOf(NEW)).toBeUndefined()
    expect((await log()).at(-1)).toEqual({
      actor: EMAIL,
      action: 'user.removed',
      detail: { email: NEW, role: 'editor' },
    })
    expect(await view(tokenIn())).toEqual({ state: 'withdrawn' })
  })

  it('does not remove the last administrator', async () => {
    expect(await remove(ADMIN)).toEqual({ status: 409, body: { error: 'last_admin' } })
    expect(access.calls).toEqual([])
    expect(await userOf(ADMIN)).toMatchObject({ accessState: 'open' })
  })

  it('keeps one administrator when both are removed at once', async () => {
    await sql([person({ email: 'tveir@example.com' })])
    const answers = await Promise.all([remove(ADMIN), remove('tveir@example.com')])
    expect(answers.filter((a) => a.status === 200)).toHaveLength(1)
    expect((await users()).filter((u) => u.role === 'admin')).toHaveLength(1)
  })

  it('keeps one administrator when one is removed as the other is demoted', async () => {
    await sql([person({ email: 'tveir@example.com' })])
    await Promise.all([remove(ADMIN), setRole('tveir@example.com', 'editor')])
    expect((await users()).filter((u) => u.role === 'admin')).toHaveLength(1)
  })

  it.each(['PUT policies/', 'GET policies/', 'GET apps/', 'POST apps/'])(
    'never says removed when "%s" fails, and finishes on another try',
    async (failing) => {
      access.fail((call) => (call.startsWith(failing) ? 'error' : undefined))
      expect(await remove(NEW)).toEqual({ status: 502, body: { error: 'access_failed' } })
      expect(await userOf(NEW)).toMatchObject({ accessState: 'closing' })
      expect((await log()).map((e) => e.action)).toEqual(['user.invited'])
      // Billing no longer counts them as a user meanwhile.
      expect(await seen(NEW)).toEqual({ role: null })
      expect(await view(tokenIn())).toEqual({ state: 'withdrawn' })

      access.fail(() => undefined)
      expect((await remove(NEW)).status).toBe(200)
      expect(access.list('policy-1')).toEqual([ADMIN])
      expect(await userOf(NEW)).toBeUndefined()
    },
  )

  it.each(['offline', 'lost'] as const)(
    'does not say removed when the outcome is unknown (%s)',
    async (failure) => {
      access.fail((call) => (call.startsWith('PUT') ? failure : undefined))
      expect((await remove(NEW)).body).toEqual({ error: 'access_failed' })
      expect(await userOf(NEW)).toMatchObject({ accessState: 'closing' })
    },
  )

  it.each([
    ['its domain', { email_domain: { domain: 'example.com' } }],
    ['the address', { email: { email: NEW } }],
    ['everyone', { everyone: {} }],
    ['a group that can’t be read here', { group: { id: 'g' } }],
  ])('does not say removed while another rule lets in %s', async (_, rule) => {
    access.addPolicy('app-1', [rule])
    expect(await remove(NEW)).toEqual({ status: 502, body: { error: 'still_allowed' } })
    expect(await userOf(NEW)).toMatchObject({ accessState: 'closing' })
    expect(access.revoked).toEqual([])
  })

  it('is not held up by rules that let in no address', async () => {
    access.addPolicy('app-1', [{ service_token: { token_id: 't' } }], 'non_identity')
    access.addPolicy('app-1', [{ email: { email: 'norduo@example.org' } }])
    expect((await remove(NEW)).status).toBe(200)
  })

  it('removes a Norduo address from the client, and says it still gets in', async () => {
    access.addPolicy('app-1', [{ email: { email: NEW } }])
    const bindings = env({ NORDUO_EMAILS: `someone@example.org, ${NEW.toUpperCase()}` })
    expect((await remove(NEW, 1, bindings)).body).toEqual({ ok: true, keeps: 'norduo' })
    expect(await userOf(NEW)).toBeUndefined()
  })

  it('leaves the address its access to another client’s site', async () => {
    await invite(NEW, 'editor', 2)
    expect((await remove(NEW)).status).toBe(200)
    expect(access.list('policy-1')).toEqual([ADMIN])
    expect(access.list('policy-2')).toEqual([OTHER_ADMIN, NEW].sort())
    expect(await userOf(NEW, 2)).toBeDefined()
  })

  it('is refused for a user of another client', async () => {
    const id = await userId(OTHER_ADMIN, 2)
    expect((await ask('DELETE', `1/users/${String(id)}`)).status).toBe(404)
  })

  it('changes nothing without the Access token', async () => {
    const res = await remove(NEW, 1, env({ ACCESS_API_TOKEN: '' }))
    expect(res.body).toEqual({ error: 'not_configured' })
    expect(await userOf(NEW)).toMatchObject({ accessState: 'open' })
  })

  it('does not start while another change to the client is under way', async () => {
    await sql([`update clients set access_locked_until = '${day(1)}' where id = 1`])
    expect((await remove(NEW)).body).toEqual({ error: 'busy' })
    later(2)
    expect((await remove(NEW)).status).toBe(200)
  })
})

describe('the daily clean-up', () => {
  it('removes an invite nobody used within 30 days, and its access', async () => {
    await invite()
    later(29)
    expect(await expireInvites(env(), new Date())).toEqual({ removed: 0, failed: 0 })
    later(31)
    expect(await expireInvites(env(), new Date())).toEqual({ removed: 1, failed: 0 })

    expect(await userOf(NEW)).toBeUndefined()
    expect(access.list('policy-1')).toEqual([ADMIN])
    expect(access.revoked).toEqual(['app-1'])
    expect((await log()).at(-1)).toEqual({
      actor: 'system',
      action: 'user.invite_expired',
      detail: { email: NEW, role: 'editor' },
    })
  })

  it('leaves the one who signed in', async () => {
    await invite()
    await seen(NEW)
    later(31)
    expect(await expireInvites(env(), new Date())).toEqual({ removed: 0, failed: 0 })
    expect(await userOf(NEW)).toMatchObject({ status: 'active' })
  })

  it('leaves an address its access to another client and to Norduo', async () => {
    await invite()
    later(20)
    await invite(NEW, 'editor', 2)
    access.addPolicy('app-1', [{ email: { email: NEW } }])
    later(31)
    const bindings = env({ NORDUO_EMAILS: NEW })
    expect(await expireInvites(bindings, new Date())).toEqual({ removed: 1, failed: 0 })
    expect(access.list('policy-2')).toEqual([OTHER_ADMIN, NEW].sort())
    expect(await userOf(NEW, 2)).toBeDefined()
  })

  it('carries on past a failure, and tries that one again', async () => {
    await invite()
    await invite(NEW, 'editor', 2)
    later(31)
    access.fail((call) => (call === 'POST apps/app-1/revoke_tokens' ? 'error' : undefined))
    expect(await expireInvites(env(), new Date())).toEqual({ removed: 1, failed: 1 })
    expect(await userOf(NEW)).toMatchObject({ accessState: 'closing' })
    expect(await userOf(NEW, 2)).toBeUndefined()

    access.fail(() => undefined)
    expect(await expireInvites(env(), new Date())).toEqual({ removed: 1, failed: 0 })
    expect(await userOf(NEW)).toBeUndefined()
  })

  it('finishes a removal that stopped half way', async () => {
    await invite()
    await seen(NEW)
    access.fail(() => 'error')
    await remove(NEW)
    access.fail(() => undefined)
    expect(await expireInvites(env(), new Date())).toEqual({ removed: 1, failed: 0 })
    expect((await log()).at(-1)).toMatchObject({ action: 'user.removed' })
  })

  it('logs a removal it finishes as a removal, however old the invite', async () => {
    await invite()
    later(31)
    access.fail(() => 'error')
    await remove(NEW)
    access.fail(() => undefined)
    expect(await expireInvites(env(), new Date())).toEqual({ removed: 1, failed: 0 })
    expect((await log()).at(-1)).toMatchObject({ action: 'user.removed' })
  })
})

describe('the invite link', () => {
  beforeEach(async () => {
    await invite()
  })

  it('shows the address, the role and the last day', async () => {
    expect(await view(tokenIn())).toEqual({
      state: 'valid',
      email: NEW,
      role: 'editor',
      expiresAt: day(30),
    })
  })

  it('says nothing for a wrong token, or on another site', async () => {
    expect(await view('0'.repeat(32))).toEqual({ state: 'invalid' })
    expect(await view(tokenIn(), 'annad')).toEqual({ state: 'invalid' })
    expect(await renew(tokenIn(), 'annad')).toEqual({ state: 'invalid' })
  })

  it('is used once its owner is in Vefstjórn, who is welcomed once', async () => {
    expect(await seen(NEW)).toEqual({
      role: 'editor',
      welcome: { name: 'Nýr Notandi', needsCard: false },
    })
    expect(await seen(NEW)).toEqual({ role: 'editor' })
    expect(await view(tokenIn())).toEqual({ state: 'accepted' })
    later(40)
    expect(await view(tokenIn())).toEqual({ state: 'accepted' })
  })

  it('does not ask for another while it still works', async () => {
    expect(await renew(tokenIn())).toEqual({ state: 'valid' })
    expect(outbox).toHaveLength(1)
  })

  it('sends a new one to the same address once it has run out', async () => {
    const first = tokenIn()
    later(31)
    expect(await view(first)).toEqual({ state: 'expired' })
    expect(await renew(first)).toEqual({ state: 'sent', email: 'n•••@example.com' })
    expect(outbox).toHaveLength(2)
    expect(outbox.at(-1)?.to).toBe(NEW)
    expect(await view(tokenIn())).toMatchObject({ state: 'valid' })
    expect((await log()).at(-1)).toMatchObject({ actor: NEW, action: 'user.invite_resent' })
    // The old link is spent.
    expect(await renew(first)).toEqual({ state: 'invalid' })
    expect(outbox).toHaveLength(2)
  })

  it('brings back the user the clean-up removed', async () => {
    later(31)
    await expireInvites(env(), new Date())
    expect(await renew(tokenIn())).toMatchObject({ state: 'sent' })
    expect(await userOf(NEW)).toMatchObject({ role: 'editor', accessState: 'open' })
    expect(access.list('policy-1')).toEqual([ADMIN, NEW])
  })

  it('tries at most once an hour', async () => {
    const first = tokenIn()
    later(31)
    mailFails = true
    expect(await renew(first)).toEqual({ state: 'failed' })
    mailFails = false
    expect(await renew(first)).toEqual({ state: 'too_soon' })
    expect(outbox).toHaveLength(1)
    later(31.05)
    expect(await renew(first)).toMatchObject({ state: 'sent' })
  })

  it('cannot be renewed once withdrawn', async () => {
    const first = tokenIn()
    await remove(NEW)
    later(31)
    expect(await view(first)).toEqual({ state: 'withdrawn' })
    expect(await renew(first)).toEqual({ state: 'withdrawn' })
    expect(outbox).toHaveLength(1)
  })

  it('starts afresh for someone invited again after being removed', async () => {
    const first = tokenIn()
    await remove(NEW)
    expect((await invite()).status).toBe(200)
    expect(await view(tokenIn())).toMatchObject({ state: 'valid' })
    expect(await view(first)).toEqual({ state: 'invalid' })
  })
})
