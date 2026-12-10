import { sign } from 'hono/jwt'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { defineCms } from '../define'
import { createCmsApi } from './index'

const cms = defineCms({
  site: {
    id: 'test',
    name: 'Test',
    url: 'https://example.com',
    locales: ['is'],
    defaultLocale: 'is',
  },
  collections: {},
})

const TEAM = 'team.cloudflareaccess.com'
const AUD = 'test-aud'
const env = { ENVIRONMENT: 'production', ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD }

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
  const publicJwk = await crypto.subtle.exportKey('jwk', pair.publicKey)
  const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
  return { publicJwk, privateJwk }
}

let trusted: Awaited<ReturnType<typeof keyPair>>
let attacker: Awaited<ReturnType<typeof keyPair>>

beforeAll(async () => {
  trusted = await keyPair()
  attacker = await keyPair()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

function serveCerts(team = TEAM) {
  const fetchMock = vi.fn((input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url !== `https://${team}/cdn-cgi/access/certs`)
      return Promise.resolve(new Response('', { status: 404 }))
    return Promise.resolve(
      Response.json({ keys: [{ ...trusted.publicJwk, kid: 'k1', alg: 'RS256', use: 'sig' }] }),
    )
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function token(privateJwk: JsonWebKey, claims: Record<string, unknown> = {}, team = TEAM) {
  const now = Math.floor(Date.now() / 1000)
  return sign(
    {
      iss: `https://${team}`,
      aud: [AUD],
      email: 'editor@example.com',
      iat: now,
      exp: now + 600,
      ...claims,
    },
    { ...privateJwk, kid: 'k1' },
    'RS256',
  )
}

function adminRequest(jwt?: string, team = TEAM, reportError?: (error: unknown) => void) {
  const app = createCmsApi(cms, { reportError })
  return app.request(
    '/admin/config',
    { headers: jwt ? { 'cf-access-jwt-assertion': jwt } : {} },
    { ...env, ACCESS_TEAM_DOMAIN: team },
  )
}

describe('admin API behind Cloudflare Access', () => {
  it('rejects a request without the Access header', async () => {
    serveCerts()
    expect((await adminRequest()).status).toBe(401)
  })

  it('rejects a forged header', async () => {
    serveCerts()
    expect((await adminRequest('not.a.jwt')).status).toBe(401)
  })

  it('rejects a token signed with a key Access did not issue', async () => {
    serveCerts()
    expect((await adminRequest(await token(attacker.privateJwk))).status).toBe(401)
  })

  it('rejects a token for another Access application', async () => {
    serveCerts()
    expect((await adminRequest(await token(trusted.privateJwk, { aud: ['other'] }))).status).toBe(
      401,
    )
  })

  it('rejects an expired token', async () => {
    serveCerts()
    const past = Math.floor(Date.now() / 1000) - 3600
    expect(
      (await adminRequest(await token(trusted.privateJwk, { iat: past - 600, exp: past }))).status,
    ).toBe(401)
  })

  it('accepts a valid Access token', async () => {
    serveCerts()
    expect((await adminRequest(await token(trusted.privateJwk))).status).toBe(200)
  })

  it('fails closed when the Access settings are missing in production', async () => {
    serveCerts()
    const app = createCmsApi(cms)
    const res = await app.request(
      '/admin/config',
      { headers: { 'cf-access-jwt-assertion': await token(trusted.privateJwk) } },
      { ENVIRONMENT: 'production' },
    )
    expect(res.status).toBe(401)
  })
})

describe('Access certs failing', () => {
  const certsUrl = (team: string) => `https://${team}/cdn-cgi/access/certs`
  const warn = () => vi.spyOn(console, 'warn').mockImplementation(() => undefined)

  /** Serves the certs until `fail` is set, then answers with `failure`. */
  function flaky(team: string, failure: () => Promise<Response>) {
    const state = { fail: false }
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      expect(input instanceof Request ? input.url : String(input)).toBe(certsUrl(team))
      expect(init?.signal).toBeInstanceOf(AbortSignal)
      if (state.fail) return failure()
      return Promise.resolve(
        Response.json({ keys: [{ ...trusted.publicJwk, kid: 'k1', alg: 'RS256', use: 'sig' }] }),
      )
    })
    vi.stubGlobal('fetch', fetchMock)
    return { state, fetchMock }
  }

  it('times out a hung certs fetch after 5 s, fails closed and reports it', async () => {
    const team = 'hung.cloudflareaccess.com'
    const log = warn()
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(AbortSignal.abort())
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_input: RequestInfo | URL, init?: RequestInit) =>
          new Promise((_, reject) => {
            const abort = () => {
              reject(new Error('timed out'))
            }
            if (init?.signal?.aborted) abort()
            else init?.signal?.addEventListener('abort', abort)
          }),
      ),
    )
    const reported: unknown[] = []
    const res = await adminRequest(
      await token(trusted.privateJwk, {}, team),
      team,
      (e) => void reported.push(e),
    )
    expect(res.status).toBe(401)
    expect(timeout).toHaveBeenCalledWith(5_000)
    expect(log).toHaveBeenCalledWith('accessCerts', 'timed out')
    expect(reported).toHaveLength(1)
  })

  it('answers 401 when no keys were ever loaded and the certs return an error', async () => {
    const team = 'never.cloudflareaccess.com'
    const log = warn()
    vi.useFakeTimers({ toFake: ['Date'] })
    const { state, fetchMock } = flaky(team, () =>
      Promise.resolve(new Response('', { status: 503 })),
    )
    state.fail = true
    const reported: unknown[] = []
    const report = (e: unknown) => void reported.push(e)
    const jwt = await token(trusted.privateJwk, {}, team)
    const res = await adminRequest(jwt, team, report)
    expect(res.status).toBe(401)
    expect(log).toHaveBeenCalledWith('accessCerts', 'Access certs: HTTP 503')
    expect(log).not.toHaveBeenCalledWith('accessToken', expect.anything())

    // Still down: not fetched or reported again within the minute, and still closed.
    expect((await adminRequest(jwt, team, report)).status).toBe(401)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(reported).toHaveLength(1)

    // Back after a minute: the keys load and the token verifies.
    vi.setSystemTime(Date.now() + 61 * 1000)
    state.fail = false
    expect(
      (await adminRequest(await token(trusted.privateJwk, {}, team), team, report)).status,
    ).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('keeps the cached keys when a refresh fails, and retries once a minute', async () => {
    const team = 'stale.cloudflareaccess.com'
    const log = warn()
    vi.useFakeTimers({ toFake: ['Date'] })
    const { state, fetchMock } = flaky(team, () => Promise.reject(new Error('network down')))
    const reported: unknown[] = []
    const report = (e: unknown) => void reported.push(e)
    expect(
      (await adminRequest(await token(trusted.privateJwk, {}, team), team, report)).status,
    ).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // The keys are past their hour, and the refresh fails: the old keys still verify.
    vi.setSystemTime(Date.now() + 61 * 60 * 1000)
    state.fail = true
    const jwt = await token(trusted.privateJwk, {}, team)
    expect((await adminRequest(jwt, team, report)).status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(reported).toHaveLength(1)
    expect(log).toHaveBeenCalledWith('accessCerts', 'network down')

    // Not retried on every request during an outage...
    expect((await adminRequest(jwt, team, report)).status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(2)

    // ...but again after a minute, and the keys refresh once Access is back.
    vi.setSystemTime(Date.now() + 61 * 1000)
    state.fail = false
    const later = await token(trusted.privateJwk, {}, team)
    expect((await adminRequest(later, team, report)).status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(reported).toHaveLength(1)
  })

  it('logs a bad token as accessToken, without the token, and does not report it', async () => {
    const team = 'bad.cloudflareaccess.com'
    const log = warn()
    serveCerts(team)
    const reported: unknown[] = []
    const forged = await token(attacker.privateJwk, {}, team)
    const past = Math.floor(Date.now() / 1000) - 3600
    const expired = await token(trusted.privateJwk, { iat: past - 600, exp: past }, team)
    for (const jwt of ['not.a.jwt', forged, expired])
      expect(
        (
          await adminRequest(jwt, team, (e) => {
            reported.push(e)
          })
        ).status,
      ).toBe(401)
    expect(log.mock.calls.map(([code]) => String(code))).toEqual([
      'accessToken',
      'accessToken',
      'accessToken',
    ])
    for (const jwt of ['not.a.jwt', forged, expired])
      expect(JSON.stringify(log.mock.calls)).not.toContain(jwt)
    expect(reported).toHaveLength(0)
  })
})
