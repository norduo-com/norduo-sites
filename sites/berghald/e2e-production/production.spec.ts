import { execFileSync } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { SEED_ADMIN, SEED_EDITOR } from '@norduo/billing/seed'
import { expect, test } from '@playwright/test'
import { sign } from 'hono/jwt'

import { expectSaved, saveButton } from '../e2e/admin'
import { ACCESS_AUD, ACCESS_TEAM, KEY_FILE } from './access'

/*
 * The deployed configuration, end to end: ENVIRONMENT=production, so the Access check and the
 * edge page cache are both on, which the main e2e run (ENVIRONMENT=development) never sees.
 * serve.ts runs the build with a fake Access team; see it for what is and isn't faked.
 */

/** A token for `email`; by default an editor, as billing's seed knows them. */
async function accessHeaders(email = SEED_EDITOR) {
  const key = JSON.parse(
    await readFile(join(import.meta.dirname, '..', KEY_FILE), 'utf8'),
  ) as JsonWebKey
  const now = Math.floor(Date.now() / 1000)
  const jwt = await sign(
    {
      iss: `https://${ACCESS_TEAM}`,
      aud: [ACCESS_AUD],
      email,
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

test.describe('Áskrift behind Access', () => {
  test('is for the administrator in the token, never an editor', async ({ request }) => {
    const get = async (path: string, headers: Record<string, string>) => {
      const res = await request.get(`/api/cms/admin/${path}`, { headers })
      return { status: res.status(), body: (await res.json()) as unknown }
    }

    const admin = await accessHeaders(SEED_ADMIN)
    // Nothing is owed here, so no red dot either.
    expect(await get('session', admin)).toEqual({
      status: 200,
      body: { subscription: true, attention: false },
    })
    expect((await get('subscription', admin)).status).toBe(200)

    // The stand-in that names a user on a dev server changes nothing here.
    const editor = { ...(await accessHeaders()), 'x-dev-user': SEED_ADMIN }
    expect(await get('session', editor)).toEqual({
      status: 200,
      body: { subscription: false, attention: false },
    })
    expect((await get('subscription', editor)).status).toBe(403)
  })
})

test.describe('the local state picker on Áskrift', () => {
  const DEV_ROUTE = '/__dev/billing-seed'

  test('is not in the build, and its route is not served', async ({ page, request }) => {
    // The route is a Vite dev-server plugin, so a built Worker has nothing at it.
    const get = await request.get(DEV_ROUTE)
    expect(get.status()).toBe(404)
    expect(await get.text()).not.toContain('"states"')
    const post = await request.post(`${DEV_ROUTE}?state=failed3`, {
      headers: { 'x-dev-billing': '1' },
    })
    expect(post.ok()).toBe(false)

    // The screen an administrator opens has no picker...
    await page.setExtraHTTPHeaders(await accessHeaders(SEED_ADMIN))
    await page.goto('/vefstjorn/subscription')
    await expect(page.getByRole('heading', { name: 'Áskrift', exact: true })).toBeVisible()
    await expect(page.getByRole('region', { name: 'Greiðslukort' })).toBeVisible()
    await expect(page.getByLabel('Prufustaða')).toHaveCount(0)

    // ...and the code that would call the route is not shipped at all.
    const assets = join(import.meta.dirname, '..', 'build/client/assets')
    const scripts = (await readdir(assets)).filter((name) => name.endsWith('.js'))
    expect(scripts.length).toBeGreaterThan(0)
    for (const name of scripts) {
      expect(await readFile(join(assets, name), 'utf8'), name).not.toContain('billing-seed')
    }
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

/** Runs a statement on the served D1, as docs/ops.md (Lock a site) does with `--remote`. */
function d1(sql: string) {
  const site = join(import.meta.dirname, '..')
  execFileSync(
    join(site, 'node_modules/.bin/wrangler'),
    [
      'd1',
      'execute',
      'berghald',
      '--local',
      '--persist-to',
      '.wrangler/e2e-production',
      '--command',
      sql,
    ],
    { cwd: site, stdio: 'pipe' },
  )
}

const lock = () => {
  d1(
    "insert into site_meta (key, value) values ('locked', 1) on conflict (key) do update set value = 1",
  )
}
const unlock = () => {
  d1("delete from site_meta where key = 'locked'")
}

test.describe('the site lock', () => {
  // Never leave the server locked for the tests after this one.
  test.afterAll(unlock)

  test('closes cached pages at once and opens them again on unlock', async ({ page, request }) => {
    // An open page in the edge cache, and a tab showing it.
    await request.get('/')
    await expect.poll(async () => (await request.get('/')).headers()['cf-cache-status']).toBe('HIT')
    await page.goto('/')

    lock()

    for (const path of ['/', '/en', '/thjonusta', '/sitemap.xml', '/llms.txt', '/no-such-page']) {
      const res = await request.get(path)
      expect(res.status(), path).toBe(503)
      expect(res.headers()['x-robots-tag'], path).toBe('noindex')
      expect(res.headers()['cache-control'], path).toBe('private, no-store')
      expect(res.headers()['cf-cache-status'], path).toBeUndefined()
    }
    expect((await request.post('/api/cms/enquiries', { data: {} })).status()).toBe(503)
    expect((await request.get('/api/cms/health?deep=1')).status()).toBe(200)

    // The tab that was already open: a link in it lands on the closed page.
    await page.getByRole('link', { name: 'Þjónusta', exact: true }).first().click()
    await expect(
      page.getByRole('heading', { name: 'Vefurinn er tímabundið lokaður.' }),
    ).toBeVisible()
    expect(new URL(page.url()).pathname).toBe('/thjonusta')

    unlock()

    const open = await request.get('/')
    expect(open.status()).toBe(200)
    await page.reload()
    await expect(
      page.getByRole('heading', { name: 'Vefurinn er tímabundið lokaður.' }),
    ).toHaveCount(0)
  })

  test('leaves Vefstjórn working, with a banner saying the site is closed', async ({ page }) => {
    lock()
    await page.setExtraHTTPHeaders(await accessHeaders())
    const refused: string[] = []
    page.on('response', (res) => {
      if (res.status() === 503 || res.status() === 204) refused.push(res.url())
    })

    await page.goto('/vefstjorn')
    const banner = page.getByRole('status').filter({ hasText: /Vefnum hefur verið lokað/ })
    await expect(banner).toBeVisible()

    await page.goto('/vefstjorn/equipment')
    await page.getByRole('link', { name: 'Nýtt', exact: true }).click()
    await page.getByLabel('Heiti').fill('Prófun í lokun')
    await saveButton(page).click()
    await expectSaved(page)
    expect(refused).toEqual([])
  })
})
