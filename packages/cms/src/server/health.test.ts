import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { defineCms } from '../define'
import { testDatabase } from '../test/d1'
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

let db: Awaited<ReturnType<typeof testDatabase>>
const api = createCmsApi(cms)

beforeAll(async () => {
  db = await testDatabase()
})
afterAll(async () => {
  await db.dispose()
})
afterEach(() => vi.unstubAllGlobals())

const deep = (env: object) => api.request('/health?deep=1', {}, env)

/** A `caches` stub keyed by URL, with no fragment, like the platform may. */
function stubCaches() {
  const store = new Map<string, Response>()
  const open = vi.fn(() =>
    Promise.resolve({
      match: (req: Request) => Promise.resolve(store.get(req.url)?.clone()),
      put: (req: Request, res: Response) => Promise.resolve(void store.set(req.url, res)),
    }),
  )
  vi.stubGlobal('caches', { open })
  return store
}

describe('GET /health', () => {
  it('stays shallow without ?deep=1, touching neither D1 nor R2', async () => {
    const res = await api.request('/health', {}, {})
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, site: 'test' })
  })

  it('answers 200 with ?deep=1 when D1 and R2 work (a missing sentinel is fine)', async () => {
    const res = await deep({ DB: db.d1, MEDIA: db.r2 })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
  })

  it('answers 503 naming d1 when D1 throws', async () => {
    const broken = {
      prepare: () => {
        throw new Error('D1 is down')
      },
    }
    const res = await deep({ DB: broken, MEDIA: db.r2 })
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ ok: false, failed: 'd1' })
  })

  it('answers 503 naming r2 when R2 throws', async () => {
    const broken = { head: () => Promise.reject(new Error('R2 is down')) }
    const res = await deep({ DB: db.d1, MEDIA: broken })
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ ok: false, failed: 'r2' })
  })

  it('checks once a minute: the second request is served from the cache', async () => {
    const store = stubCaches()
    const prepare = vi.fn((sql: string) => db.d1.prepare(sql))
    const env = { DB: { prepare }, MEDIA: db.r2 }

    const first = await deep(env)
    await Promise.resolve() // let the cache put settle
    const second = await deep(env)

    expect(first.status).toBe(200)
    expect(second.status).toBe(200)
    expect(prepare).toHaveBeenCalledTimes(1)
    expect([...store.keys()]).toEqual(['http://localhost/health?deep=1'])
    expect(first.headers.get('cache-control')).toBe('public, max-age=60')
  })
})
