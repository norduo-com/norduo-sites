import { afterEach, describe, expect, it, vi } from 'vitest'

import worker, { type Env } from './index'

afterEach(() => {
  vi.restoreAllMocks()
})

function fakeEnv(billing = () => Promise.resolve(Response.json({ ok: true }))) {
  const toBilling: {
    url: string
    method?: string
    headers: Record<string, string>
    body?: unknown
  }[] = []
  const toAssets: string[] = []
  const env = {
    ASSETS: {
      fetch: (request: Request) => {
        toAssets.push(new URL(request.url).pathname)
        return Promise.resolve(new Response('app'))
      },
    },
    BILLING: {
      fetch: (url: string, init: RequestInit) => {
        const { method, body } = init
        toBilling.push({ url, method, headers: init.headers as Record<string, string>, body })
        expect(init.signal).toBeInstanceOf(AbortSignal)
        return billing()
      },
    },
  } as unknown as Env
  return { env, toBilling, toAssets }
}

const call = (env: Env, path: string, init?: RequestInit) =>
  worker.fetch(
    new Request(`https://admin.example.com${path}`, init) as Parameters<typeof worker.fetch>[0],
    env,
  )

describe('the super admin Worker', () => {
  it('passes /api to billing’s admin routes with the Access token and nothing else', async () => {
    const { env, toBilling, toAssets } = fakeEnv()
    const res = await call(env, '/api/clients/1/log?before=9', {
      headers: {
        'cf-access-jwt-assertion': 'the.access.token',
        'x-user-email': 'someone@example.com',
        cookie: 'a=b',
      },
    })
    expect(res.status).toBe(200)
    expect(toBilling).toEqual([
      {
        url: 'https://billing/admin/clients/1/log?before=9',
        method: 'GET',
        headers: { 'cf-access-jwt-assertion': 'the.access.token' },
      },
    ])
    expect(toAssets).toEqual([])
  })

  it('cannot be walked out of billing’s admin routes', async () => {
    const { env, toBilling } = fakeEnv()
    for (const path of ['/api/../sites/demo/billing', '/api/%2e%2e/sites/demo/billing']) {
      await call(env, path)
    }
    // Resolved before the Worker sees it, so it is no longer an /api path at all.
    expect(toBilling).toEqual([])
    await call(env, '/api/..%2Fsites%2Fdemo%2Fbilling')
    expect(toBilling.map((b) => new URL(b.url).pathname)).toEqual([
      '/admin/..%2Fsites%2Fdemo%2Fbilling',
    ])
  })

  const own = {
    origin: 'https://admin.example.com',
    'sec-fetch-site': 'same-origin',
    'content-type': 'application/json',
    'cf-access-jwt-assertion': 'the.access.token',
  }

  it('passes on a change the app itself sent', async () => {
    const { env, toBilling } = fakeEnv()
    for (const method of ['POST', 'PATCH', 'DELETE']) {
      const res = await call(env, '/api/clients/1/users', {
        method,
        headers: { ...own, cookie: 'a=b' },
        body: '{"role":"admin"}',
      })
      expect(res.status, method).toBe(200)
    }
    expect(toBilling.map((b) => [b.method, b.headers, b.body])).toEqual(
      ['POST', 'PATCH', 'DELETE'].map((method) => [
        method,
        { 'cf-access-jwt-assertion': 'the.access.token', 'content-type': 'application/json' },
        '{"role":"admin"}',
      ]),
    )
  })

  it.each([
    ['another website', { origin: 'https://elsewhere.example' }],
    ['no origin', { origin: undefined }],
    ['an opaque origin', { origin: 'null' }],
    ['a sibling subdomain', { 'sec-fetch-site': 'same-site' }],
    ['another site, by the browser’s word', { 'sec-fetch-site': 'cross-site' }],
    ['a form', { 'content-type': 'application/x-www-form-urlencoded' }],
    ['a form posing as text', { 'content-type': 'text/plain' }],
  ])('refuses a change from %s', async (_, changed) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { env, toBilling } = fakeEnv()
    const headers = Object.fromEntries(
      Object.entries({ ...own, ...changed }).filter(
        (h): h is [string, string] => h[1] !== undefined,
      ),
    )
    for (const method of ['POST', 'PATCH', 'DELETE']) {
      const res = await call(env, '/api/clients/1/users', { method, headers, body: '{}' })
      expect(res.status, method).toBe(403)
    }
    expect(toBilling).toEqual([])
  })

  it('takes no other method', async () => {
    const { env, toBilling } = fakeEnv()
    for (const method of ['PUT', 'HEAD', 'OPTIONS']) {
      expect((await call(env, '/api/overview', { method })).status, method).toBe(405)
    }
    expect(toBilling).toEqual([])
  })

  it('serves the app for everything else', async () => {
    const { env, toBilling, toAssets } = fakeEnv()
    await call(env, '/')
    await call(env, '/vidskiptavinir/3')
    expect(toAssets).toEqual(['/', '/vidskiptavinir/3'])
    expect(toBilling).toEqual([])
  })

  it('answers 502, and says so in the log, when billing does not answer', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { env } = fakeEnv(() => Promise.reject(new DOMException('late', 'TimeoutError')))
    const res = await call(env, '/api/overview')
    expect(res.status).toBe(502)
    expect(warn).toHaveBeenCalledWith('adminBilling', 'TimeoutError')
  })
})
