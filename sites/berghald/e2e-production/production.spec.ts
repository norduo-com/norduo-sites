import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'
import { sign } from 'hono/jwt'

import { ACCESS_AUD, ACCESS_TEAM, KEY_FILE } from './access'

/*
 * The deployed configuration, end to end: ENVIRONMENT=production, so the Access check and the
 * edge page cache are both on, which the main e2e run (ENVIRONMENT=development) never sees.
 * serve.ts runs the build with a fake Access team; see it for what is and isn't faked.
 */

async function accessHeaders() {
  const key = JSON.parse(
    await readFile(join(import.meta.dirname, '..', KEY_FILE), 'utf8'),
  ) as JsonWebKey
  const now = Math.floor(Date.now() / 1000)
  const jwt = await sign(
    {
      iss: `https://${ACCESS_TEAM}`,
      aud: [ACCESS_AUD],
      email: 'editor@example.com',
      iat: now,
      exp: now + 600,
    },
    key,
    'RS256',
  )
  return { 'cf-access-jwt-assertion': jwt }
}

test.describe('Access on the admin API', () => {
  test('refuses a request with no token, or a token Access did not sign', async ({ request }) => {
    for (const path of ['/api/cms/admin/config', '/api/cms/admin/content/equipment']) {
      expect((await request.get(path)).status()).toBe(401)
      expect(
        (await request.get(path, { headers: { 'cf-access-jwt-assertion': 'x.y.z' } })).status(),
      ).toBe(401)
    }
    expect((await request.post('/api/cms/admin/reset')).status()).toBe(401)
    // The public health check stays open.
    expect((await request.get('/api/cms/health')).status()).toBe(200)
  })

  test('lets a request through with a valid token', async ({ request }) => {
    const res = await request.get('/api/cms/admin/config', { headers: await accessHeaders() })
    expect(res.status()).toBe(200)
  })
})

test.describe('the edge page cache', () => {
  // One page, one cache entry: the steps depend on each other.
  test.describe.configure({ mode: 'serial' })

  /** `cf-cache-status` is set by the Cache API (here Miniflare's) on a response it matched. */
  const status = async (request: Parameters<Parameters<typeof test>[2]>[0]['request']) => {
    const res = await request.get('/')
    expect(res.status()).toBe(200)
    // Hit or miss, the browser must not keep the page past a deploy.
    expect(res.headers()['cache-control']).toBe('private, no-cache')
    return res.headers()['cf-cache-status']
  }

  test('a second request for a page is a cache hit', async ({ request }) => {
    await status(request)
    // The page is stored after the response (waitUntil), so give it a moment.
    await expect.poll(() => status(request)).toBe('HIT')
  })

  test('a save in Vefstjórn goes through Access', async ({ request }) => {
    const saved = await request.post('/api/cms/admin/content/equipment', {
      headers: await accessHeaders(),
      data: { status: 'published', locale: 'is', data: { name: `Prófun ${String(Date.now())}` } },
    })
    expect(saved.status()).toBe(201)
  })

  test('the next request after that save is a miss, which then caches again', async ({
    request,
  }) => {
    // The content version is part of the cache key's query string. (It once sat in the URL
    // fragment, which the Cache API drops, so a save left the old page cached: #128.)
    expect(await status(request)).not.toBe('HIT')
    await expect.poll(() => status(request)).toBe('HIT')
  })
})
