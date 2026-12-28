import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { defineCms } from '../define'
import { text } from '../fields'
import { testDatabase } from '../test/d1'
import { createCmsApi, type EnquiryHooks } from './index'
import { isLocked, LOCK_HEADER, lockedResponse, siteState } from './lock'
import type { Overview } from './overview'

const cms = defineCms({
  site: {
    id: 'test',
    name: 'Test',
    url: 'https://example.com',
    locales: ['is', 'en'],
    defaultLocale: 'is',
  },
  collections: { equipment: { fields: { name: text() } } },
})

let db: Awaited<ReturnType<typeof testDatabase>>
beforeAll(async () => {
  db = await testDatabase()
})
afterAll(async () => {
  await db.dispose()
})
beforeEach(async () => {
  await db.reset()
})

/** The documented commands (docs/ops.md, Lock a site). */
const lock = () =>
  db.d1
    .prepare(
      "insert into site_meta (key, value) values ('locked', 1) on conflict (key) do update set value = 1",
    )
    .run()
const unlock = () => db.d1.prepare("delete from site_meta where key = 'locked'").run()

describe('siteState', () => {
  it('is open until the row is written, and open again once it is gone', async () => {
    expect(await siteState(db.d1)).toEqual({ contentVersion: 0, locked: false })
    await lock()
    await lock()
    expect(await isLocked(db.d1)).toBe(true)
    await unlock()
    expect(await isLocked(db.d1)).toBe(false)
  })

  it('reads the content version with it, and counts 0 as open', async () => {
    await db.d1
      .prepare("insert into site_meta (key, value) values ('content_version', 7), ('locked', 0)")
      .run()
    expect(await siteState(db.d1)).toEqual({ contentVersion: 7, locked: false })
  })
})

describe('lockedResponse', () => {
  const page = vi.fn(() => Promise.resolve('<p>closed</p>'))
  const ask = (path: string, init?: RequestInit) =>
    lockedResponse(new Request(`https://example.com${path}`, init), page)

  it.each([
    '/',
    '/en/about',
    '/sitemap.xml',
    '/llms.txt',
    '/vefstjornx',
    '/vefstjorn%2Fx',
    '/api/nothing',
    '/__MANIFEST',
    '/__manifest/',
  ])('closes %s with a 503 that nothing may keep or index', async (path) => {
    const res = await ask(path)
    expect(res?.status).toBe(503)
    expect(res?.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(res?.headers.get('cache-control')).toBe('private, no-store')
    expect(res?.headers.get('x-robots-tag')).toBe('noindex')
    expect(res?.headers.get(LOCK_HEADER)).toBe('1')
    expect(await res?.text()).toBe('<p>closed</p>')
  })

  it.each([
    '/vefstjorn',
    '/vefstjorn/',
    '/vefstjorn/team/a',
    '/vefstjorn.data',
    '/Vefstjorn',
    '/%76efstjorn',
    '/__manifest',
  ])('leaves %s open', async (path) => {
    expect(await ask(path)).toBeNull()
  })

  it.each([
    ['/_.data', '/'],
    ['/_root.data', '/'],
    ['/en.data', '/en'],
    ['/en/_.data', '/en/'],
    ['/verkefni/a.data?_routes=x', '/verkefni/a'],
    ['//evil.example.data', '/evil.example'],
  ])('sends an open tab asking for %s to a full load of %s', async (path, to) => {
    const res = await ask(path)
    expect(res?.status).toBe(204)
    expect(res?.headers.get('x-remix-redirect')).toBe(to)
    expect(res?.headers.get('x-remix-reload-document')).toBe('true')
    expect(res?.headers.get('cache-control')).toBe('private, no-store')
  })

  it('draws no page for a HEAD request', async () => {
    page.mockClear()
    const res = await ask('/', { method: 'HEAD' })
    expect(res?.status).toBe(503)
    expect(page).not.toHaveBeenCalled()
  })
})

describe('a locked site’s API', () => {
  // Never reached: a locked site answers before the form is looked at.
  const check = vi.fn(() => Promise.resolve(null))
  const app = createCmsApi(cms, { enquiries: { check } as unknown as EnquiryHooks })
  const call = (method: string, path: string, body?: string) =>
    app.request(
      path,
      { method, ...(body === undefined ? {} : { body }) },
      { DB: db.d1, MEDIA: db.r2, ENVIRONMENT: 'development' },
    )

  it.each([
    ['POST', '/enquiries'],
    ['PUT', '/enquiries/abc/photos/0/full?t=x'],
    ['POST', '/enquiries/abc/finish?t=x'],
  ])('takes nothing from the quote form: %s %s', async (method, path) => {
    await lock()
    const res = await call(method, path, '{}')
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ error: 'Locked' })
    expect(check).not.toHaveBeenCalled()
  })

  // An open site takes an enquiry unverified while siteverify is down; a locked one takes none.
  it('takes no enquiry during a Turnstile outage either', async () => {
    await lock()
    const siteverify = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('down'))
    const enquiry = { name: 'Jón', email: 'jon@example.com', message: 'Hellulögn', token: 't' }
    const res = await app.request(
      '/enquiries',
      { method: 'POST', body: JSON.stringify(enquiry) },
      { DB: db.d1, MEDIA: db.r2, TURNSTILE_SECRET: 'secret' },
    )
    expect(res.status).toBe(503)
    expect(siteverify).not.toHaveBeenCalled()
    expect(await db.d1.prepare('select count(*) as n from enquiries').first('n')).toBe(0)
    siteverify.mockRestore()
  })

  it('keeps health, the admin and the client’s signed links working', async () => {
    await lock()
    expect((await call('GET', '/health')).status).toBe(200)
    expect((await call('GET', '/health?deep=1')).status).toBe(200)
    expect((await call('GET', '/admin/content/equipment')).status).toBe(200)
    // Refused for their signature (403/404), not for the lock.
    for (const [method, path] of [
      ['GET', '/enquiries/abc/job?sig=x'],
      ['POST', '/enquiries/abc/job?sig=x'],
      ['GET', '/enquiries/abc/photos/0/full?sig=x'],
    ] as const) {
      expect((await call(method, path)).status).not.toBe(503)
    }
  })

  it('tells Yfirlit whether the site is locked', async () => {
    const locked = async () =>
      (await (await call('GET', '/admin/overview')).json<Overview>()).locked
    expect(await locked()).toBe(false)
    await lock()
    expect(await locked()).toBe(true)
  })
})
