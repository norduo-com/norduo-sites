import { afterEach, describe, expect, it, vi } from 'vitest'

import worker, { type Env } from './index'

afterEach(() => {
  vi.restoreAllMocks()
})

function fakeEnv(billing = () => Promise.resolve(Response.json({ ok: true }))) {
  const toBilling: { url: string; headers: Record<string, string> }[] = []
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
        toBilling.push({ url, headers: init.headers as Record<string, string> })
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

  it('reads only', async () => {
    const { env, toBilling } = fakeEnv()
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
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
