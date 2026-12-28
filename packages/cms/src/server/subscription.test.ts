import { sign } from 'hono/jwt'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { type CmsConfig, defineCms } from '../define'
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

  it.each([
    ['a site with the screen', billed, true],
    ['a site without it', unbilled, false],
  ])('passes billing’s welcome on for %s', async (_, config, needsCard) => {
    const billing = fakeBilling(() =>
      Promise.resolve(
        Response.json({ role: 'admin', welcome: { name: 'Nýr Notandi', needsCard: true } }),
      ),
    )
    const res = await ask('/admin/session', { ...dev, ...billing }, { config })
    expect(res.body).toMatchObject({ welcome: { name: 'Nýr Notandi', needsCard } })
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
