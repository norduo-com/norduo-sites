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

describe('GET /admin/subscription/invoices', () => {
  const PDF = '/admin/subscription/invoices/2027-0001'
  const ZIP = '/admin/subscription/invoices.zip'

  const get = (path: string, env: object, config: CmsConfig = billed) =>
    createCmsApi(config).request(path, { headers: { 'x-dev-user': 'admin@example.com' } }, env)

  const file = () =>
    Promise.resolve(
      new Response('bytes', {
        headers: {
          'content-type': 'application/pdf',
          'content-disposition': 'attachment; filename="a.pdf"',
          'set-cookie': 'not=passed',
        },
      }),
    )

  it('passes billing’s file through, asked for this site in the signed-in user’s name', async () => {
    const billing = fakeBilling(file)
    const env = { ...dev, ...billing }
    for (const path of [PDF, ZIP]) {
      const res = await get(path, env)
      expect(res.status).toBe(200)
      expect(Object.fromEntries(res.headers)).toEqual({
        'content-type': 'application/pdf',
        'content-disposition': 'attachment; filename="a.pdf"',
        'cache-control': 'private, no-store',
      })
      expect(await res.text()).toBe('bytes')
    }
    expect(billing.asked).toEqual([
      { method: 'GET', path: '/sites/demo/invoices/2027-0001', email: 'admin@example.com' },
      { method: 'GET', path: '/sites/demo/invoices.zip', email: 'admin@example.com' },
    ])
  })

  it('limits the wait for the answer, not the download', async () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const signals: (AbortSignal | null | undefined)[] = []
    const answering = (answer: (signal: AbortSignal | null | undefined) => Promise<Response>) => ({
      ...dev,
      BILLING: {
        fetch: (_: string, init: RequestInit) => {
          signals.push(init.signal)
          return answer(init.signal)
        },
      },
    })
    expect((await get(ZIP, answering(file))).status).toBe(200)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(signals[0]?.aborted).toBe(false)

    const silent = (signal: AbortSignal | null | undefined) =>
      new Promise<Response>((_, reject) => {
        signal?.addEventListener('abort', () => {
          reject(new Error('aborted'))
        })
      })
    const res = get(ZIP, answering(silent))
    await vi.advanceTimersByTimeAsync(60_000)
    expect((await res).status).toBe(502)
    vi.useRealTimers()
  })

  it('passes on billing’s refusal and its failures', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    for (const [billed, status] of [
      [403, 403],
      [404, 404],
      [500, 502],
    ] as const) {
      const answer = () => Promise.resolve(new Response('{}', { status: billed }))
      expect((await get(PDF, { ...dev, ...fakeBilling(answer) })).status).toBe(status)
    }
  })

  it('asks billing for nothing but an invoice number', async () => {
    const billing = fakeBilling(file)
    for (const number of ['..', '%2e%2e%2fbilling', '2027-0001%2F..', 'abc', '2027-1']) {
      const res = await get(`/admin/subscription/invoices/${number}`, { ...dev, ...billing })
      expect(res.status, number).toBe(404)
    }
    expect(billing.asked).toEqual([])
  })

  it('is not there without the binding or on a site without the screen', async () => {
    const billing = fakeBilling(file)
    for (const path of [PDF, ZIP]) {
      expect((await get(path, dev)).status).toBe(404)
      expect((await get(path, { ...dev, ...billing }, unbilled)).status).toBe(404)
    }
    expect(billing.asked).toEqual([])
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
