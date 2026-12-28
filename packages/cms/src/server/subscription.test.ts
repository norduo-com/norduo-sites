import { sign } from 'hono/jwt'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { type CmsConfig, defineCms } from '../define'
import { createDevPayRoute } from './dev-pay'
import { createCmsApi } from './index'

const site = {
  id: 'demo',
  name: 'Demo',
  url: 'https://example.com',
  locales: ['is'] as const,
  defaultLocale: 'is',
}
const billed = defineCms({ site, subscription: true, collections: {} })
const unbilled = defineCms({ site, collections: {} })

const view = { state: 'active' }

/** A billing Worker that knows one administrator and one editor, and notes what it is asked. */
function fakeBilling(answer?: () => Promise<Response>) {
  const asked: { method: string; path: string; email: string | null }[] = []
  const binding = {
    fetch: (input: string, init: RequestInit) => {
      const path = new URL(input).pathname
      const email = new Headers(init.headers).get('x-user-email')
      asked.push({ method: init.method ?? 'GET', path, email })
      if (answer) return answer()
      const role =
        email === 'admin@example.com' ? 'admin' : email === 'editor@example.com' ? 'editor' : null
      if (path.endsWith('/seen')) return Promise.resolve(Response.json({ role }))
      return Promise.resolve(
        role === 'admin' ? Response.json(view) : new Response('{}', { status: 403 }),
      )
    },
  }
  return { asked, BILLING: binding as unknown as Fetcher }
}

const dev = { ENVIRONMENT: 'development' }

const ask = async (
  path: '/admin/session' | '/admin/subscription',
  env: object,
  { config = billed, headers = {} }: { config?: CmsConfig; headers?: HeadersInit } = {},
) => {
  const res = await createCmsApi(config).request(path, { headers }, env)
  return { status: res.status, body: await res.json() }
}

const as = (email: string) => ({ headers: { 'x-dev-user': email } })

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('GET /admin/session', () => {
  it('gives an administrator the subscription screen and tells billing they were seen', async () => {
    const billing = fakeBilling()
    expect(await ask('/admin/session', { ...dev, ...billing })).toEqual({
      status: 200,
      body: { subscription: true },
    })
    expect(billing.asked).toEqual([
      { method: 'POST', path: '/sites/demo/seen', email: 'admin@example.com' },
    ])
  })

  it('keeps it from an editor, who is still seen', async () => {
    const billing = fakeBilling()
    const res = await ask('/admin/session', { ...dev, ...billing }, as('editor@example.com'))
    expect(res.body).toEqual({ subscription: false })
    expect(billing.asked).toHaveLength(1)
  })

  it('records who was seen on a site without the screen, too', async () => {
    const billing = fakeBilling()
    const res = await ask('/admin/session', { ...dev, ...billing }, { config: unbilled })
    expect(res.body).toEqual({ subscription: false })
    expect(billing.asked).toHaveLength(1)
  })

  it('has no screen without the billing binding', async () => {
    expect((await ask('/admin/session', dev)).body).toEqual({ subscription: false })
  })

  it('has no screen when billing fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    for (const answer of [
      () => Promise.reject(new Error('down')),
      () => Promise.resolve(new Response('oops', { status: 500 })),
    ]) {
      const res = await ask('/admin/session', { ...dev, ...fakeBilling(answer) })
      expect(res).toEqual({ status: 200, body: { subscription: false } })
    }
    expect(warn).toHaveBeenCalledTimes(2)
  })
})

describe('GET /admin/subscription', () => {
  it('passes billing’s answer to an administrator', async () => {
    const billing = fakeBilling()
    expect(await ask('/admin/subscription', { ...dev, ...billing })).toEqual({
      status: 200,
      body: view,
    })
    expect(billing.asked[0]?.path).toBe('/sites/demo/billing')
  })

  it('refuses an editor', async () => {
    const env = { ...dev, ...fakeBilling() }
    expect((await ask('/admin/subscription', env, as('editor@example.com'))).status).toBe(403)
  })

  it('is not there without the binding or on a site without the screen', async () => {
    expect((await ask('/admin/subscription', dev)).status).toBe(404)
    const billing = fakeBilling()
    const res = await ask('/admin/subscription', { ...dev, ...billing }, { config: unbilled })
    expect(res.status).toBe(404)
    expect(billing.asked).toEqual([])
  })

  it('passes on that there is no subscription yet, without calling it a failure', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const answer = () => Promise.resolve(new Response('{}', { status: 404 }))
    const env = { ...dev, ...fakeBilling(answer) }
    expect((await ask('/admin/subscription', env)).status).toBe(404)
    expect(warn).not.toHaveBeenCalled()
  })

  it('says billing is unavailable when it fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const env = { ...dev, ...fakeBilling(() => Promise.reject(new Error('down'))) }
    expect(await ask('/admin/subscription', env)).toEqual({
      status: 502,
      body: { error: 'billingUnavailable' },
    })
  })
})

describe('POST /admin/subscription/card-link', () => {
  const HERE = 'http://localhost/vefstjorn/subscription'

  /** Billing answers a link request as it does: the address in two parts. */
  function linking(answer: { base: string | null; path: string } | number) {
    const calls: { path: string; body: unknown; email: string | null }[] = []
    const binding = {
      fetch: (input: string, init: RequestInit) => {
        const headers = new Headers(init.headers)
        calls.push({
          path: new URL(input).pathname,
          body: JSON.parse(typeof init.body === 'string' ? init.body : 'null'),
          email: headers.get('x-user-email'),
        })
        return Promise.resolve(
          typeof answer === 'number'
            ? new Response('{}', { status: answer })
            : Response.json(answer),
        )
      },
    }
    return { calls, BILLING: binding as unknown as Fetcher }
  }

  const post = async (env: object, body: unknown, config: CmsConfig = billed) => {
    const res = await createCmsApi(config).request(
      '/admin/subscription/card-link',
      {
        method: 'POST',
        headers: { 'x-dev-user': 'admin@example.com', 'content-type': 'application/json' },
        body: JSON.stringify(body),
      },
      env,
    )
    return { status: res.status, body: await res.json<Record<string, string>>() }
  }

  it('asks billing for the signed-in user and gives back the address in one piece', async () => {
    const billing = linking({ base: 'https://pay.example', path: '/card?t=abc' })
    const res = await post({ ...dev, ...billing }, { returnTo: `${HERE}?card=old#x` })
    expect(res).toEqual({ status: 200, body: { url: 'https://pay.example/card?t=abc' } })
    // Billing is told where to come back to: this screen, without what the last visit left.
    expect(billing.calls).toEqual([
      { path: '/sites/demo/card-link', body: { returnTo: HERE }, email: 'admin@example.com' },
    ])
  })

  it('serves the card page itself, under /__dev/pay, where billing has no address', async () => {
    const billing = linking({ base: null, path: '/card?t=abc' })
    const BILLING_PAY = { fetch: () => Promise.resolve(new Response('page')) } as unknown as Fetcher
    const res = await post({ ...dev, ...billing, BILLING_PAY }, { returnTo: HERE })
    expect(res.body.url).toBe('http://localhost/__dev/pay/card?t=abc')
    // Without that binding, or outside development, there is nowhere to send them.
    expect((await post({ ...dev, ...billing }, { returnTo: HERE })).status).toBe(502)
    expect(
      (await post({ ENVIRONMENT: 'production', ...billing, BILLING_PAY }, { returnTo: HERE }))
        .status,
    ).toBe(401)
  })

  it('sends the person back only to this site', async () => {
    const billing = linking({ base: 'https://pay.example', path: '/card?t=abc' })
    for (const returnTo of ['https://evil.example/vefstjorn/subscription', 'nonsense', 3, null]) {
      expect((await post({ ...dev, ...billing }, { returnTo })).status).toBe(400)
    }
    expect(billing.calls).toEqual([])
  })

  it("passes on billing's refusal and its failures", async () => {
    expect((await post({ ...dev, ...linking(403) }, { returnTo: HERE })).status).toBe(403)
    expect((await post({ ...dev, ...linking(503) }, { returnTo: HERE })).status).toBe(502)
  })

  it('is not there without the binding or on a site without the screen', async () => {
    expect((await post(dev, { returnTo: HERE })).status).toBe(404)
    const billing = linking({ base: 'https://pay.example', path: '/card?t=abc' })
    expect((await post({ ...dev, ...billing }, { returnTo: HERE }, unbilled)).status).toBe(404)
  })
})

describe('changing a saved card', () => {
  const send = async (method: string, path: string, env: object, config: CmsConfig = billed) => {
    const res = await createCmsApi(config).request(
      `/admin/subscription/cards/${path}`,
      { method, headers: { 'x-dev-user': 'admin@example.com' } },
      env,
    )
    return { status: res.status, body: await res.json() }
  }

  it('asks billing in the signed-in user’s name and gives back the new view', async () => {
    const billing = fakeBilling()
    const env = { ...dev, ...billing }
    expect(await send('PUT', '2/primary', env)).toEqual({ status: 200, body: view })
    expect(await send('DELETE', '2', env)).toEqual({ status: 200, body: view })
    expect(billing.asked).toEqual([
      { method: 'POST', path: '/sites/demo/cards/2/primary', email: 'admin@example.com' },
      { method: 'DELETE', path: '/sites/demo/cards/2', email: 'admin@example.com' },
    ])
  })

  it('takes no POST, which another site’s form could send', async () => {
    const billing = fakeBilling()
    const res = await createCmsApi(billed).request(
      '/admin/subscription/cards/2/primary',
      { method: 'POST', headers: { 'x-dev-user': 'admin@example.com' } },
      { ...dev, ...billing },
    )
    expect(res.status).toBe(404)
    expect(billing.asked).toEqual([])
  })

  it('takes only a number for a card, so nothing else reaches billing’s address', async () => {
    const billing = fakeBilling()
    for (const card of ['abc', '1.5', '..%2F..%2Fseen', '%2e%2e']) {
      // Some of these match no route at all, whose answer isn't JSON.
      const res = await createCmsApi(billed).request(
        `/admin/subscription/cards/${card}`,
        { method: 'DELETE', headers: { 'x-dev-user': 'admin@example.com' } },
        { ...dev, ...billing },
      )
      expect(res.status, card).toBe(404)
    }
    expect(billing.asked).toEqual([])
  })

  it('passes on why billing refused, and logs it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    for (const [status, error] of [
      [404, 'notFound'],
      [409, 'primary'],
      [409, 'lastCard'],
      [409, 'pending'],
    ] as const) {
      const answer = () => Promise.resolve(Response.json({ error }, { status }))
      const res = await send('DELETE', '2', { ...dev, ...fakeBilling(answer) })
      expect(res).toEqual({ status, body: { error } })
      expect(warn).toHaveBeenLastCalledWith('billing-card', error)
    }
    const answer = () => Promise.resolve(new Response('{}', { status: 403 }))
    expect((await send('DELETE', '2', { ...dev, ...fakeBilling(answer) })).status).toBe(403)
  })

  it('says billing is unavailable when it fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const env = { ...dev, ...fakeBilling(() => Promise.reject(new Error('down'))) }
    expect(await send('PUT', '2/primary', env)).toEqual({
      status: 502,
      body: { error: 'billingUnavailable' },
    })
  })

  it('is not there without the binding or on a site without the screen', async () => {
    expect((await send('DELETE', '2', dev)).status).toBe(404)
    const billing = fakeBilling()
    expect((await send('DELETE', '2', { ...dev, ...billing }, unbilled)).status).toBe(404)
    expect(billing.asked).toEqual([])
  })
})

describe('the local card page route', () => {
  const route = createDevPayRoute()
  const forwarded: string[] = []
  const BILLING_PAY = {
    fetch: (request: Request) => {
      forwarded.push(`${request.method} ${request.url}`)
      return Promise.resolve(new Response('card page'))
    },
  } as unknown as Fetcher

  it('hands what is under /__dev/pay to billing, without the prefix', async () => {
    const res = await route.request(
      'http://localhost/__dev/pay/card?t=abc',
      { method: 'POST' },
      { ENVIRONMENT: 'development', BILLING_PAY },
    )
    expect(await res.text()).toBe('card page')
    expect(forwarded.at(-1)).toBe('POST https://pay/card?t=abc')
  })

  it('does not exist in production, on a real host or without the binding', async () => {
    const asked = forwarded.length
    for (const [url, env] of [
      ['http://localhost/__dev/pay/card', { ENVIRONMENT: 'production', BILLING_PAY }],
      ['https://berghald.is/__dev/pay/card', { ENVIRONMENT: 'development', BILLING_PAY }],
      ['http://localhost/__dev/pay/card', { ENVIRONMENT: 'development' }],
    ] as const) {
      expect((await route.request(url, {}, env)).status, url).toBe(404)
    }
    expect(forwarded).toHaveLength(asked)
  })
})

describe('behind Cloudflare Access', () => {
  const TEAM = 'subscription.cloudflareaccess.com'
  const env = { ENVIRONMENT: 'production', ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: 'aud' }

  async function access(email: string) {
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
    const publicJwk = await crypto.subtle.exportKey('jwk', pair.publicKey)
    const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
    vi.stubGlobal('fetch', () =>
      Promise.resolve(Response.json({ keys: [{ ...publicJwk, kid: email, alg: 'RS256' }] })),
    )
    const now = Math.floor(Date.now() / 1000)
    return sign(
      { iss: `https://${TEAM}`, aud: ['aud'], email, iat: now, exp: now + 600 },
      { ...privateJwk, kid: email },
      'RS256',
    )
  }

  it('asks billing about the address in the token, never one in a header', async () => {
    const billing = fakeBilling()
    const headers = {
      'cf-access-jwt-assertion': await access('editor@example.com'),
      'x-dev-user': 'admin@example.com',
      'x-user-email': 'admin@example.com',
    }
    const res = await ask('/admin/subscription', { ...env, ...billing }, { headers })
    expect(res.status).toBe(403)
    expect(billing.asked[0]?.email).toBe('editor@example.com')
  })

  it('asks billing nothing without a token', async () => {
    const billing = fakeBilling()
    const res = await ask('/admin/session', { ...env, ...billing }, as('admin@example.com'))
    expect(res.status).toBe(401)
    expect(billing.asked).toEqual([])
  })
})
