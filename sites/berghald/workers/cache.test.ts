import { afterEach, describe, expect, it, vi } from 'vitest'

import { cacheUrl, withPageCache } from './cache'

const version = vi.hoisted(() => ({ current: 7 }))
/** What D1 says about the lock; `down` makes the read fail. */
const lock = vi.hoisted(() => ({ locked: false, down: false }))

// runMode and lockedResponse stay the real ones: which hosts and values count as development,
// and which paths a lock closes, are part of what the cache tests check.
vi.mock('@norduo/cms/server', async () => ({
  ...(await vi.importActual<object>('../../../packages/cms/src/server/run-mode')),
  ...(await vi.importActual<object>('../../../packages/cms/src/server/lock')),
  siteState: () =>
    lock.down
      ? Promise.reject(new Error('D1 down'))
      : Promise.resolve({ contentVersion: version.current, locked: lock.locked }),
  PREVIEW_PARAM: 'forskodun',
}))

vi.mock('./locked', () => ({ lockedPage: () => Promise.resolve('closed') }))

/**
 * A `caches` stub keyed on the URL without its fragment, as the platform may: a key that
 * relied on a fragment would collapse into one entry here.
 */
function stubCaches() {
  const store = new Map<string, Response>()
  const id = (req: Request) => {
    const url = new URL(req.url)
    url.hash = ''
    return url.href
  }
  vi.stubGlobal('caches', {
    open: () =>
      Promise.resolve({
        match: (req: Request) => Promise.resolve(store.get(id(req))?.clone()),
        put: (req: Request, res: Response) => Promise.resolve(void store.set(id(req), res)),
      }),
  })
  return store
}

const key = (href: string) => cacheUrl(new URL(href)).href

describe('cacheUrl', () => {
  it('drops params the site does not read', () => {
    expect(key('https://berghald.is/verkefni?utm_source=fb&fbclid=1&x=42')).toBe(
      'https://berghald.is/verkefni',
    )
  })

  it("keeps React Router's own params, sorted", () => {
    expect(key('https://berghald.is/verkefni.data?x=1&_routes=routes%2Fpage')).toBe(
      'https://berghald.is/verkefni.data?_routes=routes%2Fpage',
    )
    expect(key('https://berghald.is/__manifest?version=abc&paths=%2F%2C%2Fen')).toBe(
      key('https://berghald.is/__manifest?paths=%2F%2C%2Fen&version=abc'),
    )
  })
})

describe('withPageCache', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('renders a random query from the clean URL and caches it once', async () => {
    const store = stubCaches()
    const env = { ENVIRONMENT: 'production', CF_VERSION_METADATA: { id: 'd1' } } as unknown as Env
    const waits: Promise<unknown>[] = []
    const ctx = { waitUntil: (p: Promise<unknown>) => void waits.push(p) }
    const rendered: string[] = []
    const render = (req: Request) => {
      rendered.push(req.url)
      return Promise.resolve(new Response('page'))
    }

    await withPageCache(new Request('https://berghald.is/?x=1'), env, ctx, render)
    await Promise.all(waits)
    await withPageCache(new Request('https://berghald.is/?x=2'), env, ctx, render)

    expect(rendered).toEqual(['https://berghald.is/'])
    expect(store.size).toBe(1)
  })

  describe('run mode', () => {
    const cached = async (environment: string | undefined, url: string) => {
      const store = stubCaches()
      const env = { ENVIRONMENT: environment, CF_VERSION_METADATA: { id: 'd1' } } as unknown as Env
      const waits: Promise<unknown>[] = []
      const ctx = { waitUntil: (p: Promise<unknown>) => void waits.push(p) }
      await withPageCache(new Request(url), env, ctx, () => Promise.resolve(new Response('page')))
      await Promise.all(waits)
      return store.size === 1
    }

    it('skips the cache in development on a local host', async () => {
      expect(await cached('development', 'http://localhost:5173/')).toBe(false)
      expect(await cached('development', 'http://127.0.0.1:5173/')).toBe(false)
    })

    it('caches an unknown or missing value, and development on a real host, as production', async () => {
      expect(await cached(undefined, 'https://berghald.is/')).toBe(true)
      expect(await cached('prod', 'https://berghald.is/')).toBe(true)
      expect(await cached('development', 'https://berghald.is/')).toBe(true)
    })
  })

  it('caches a page again when the season turns', async () => {
    const store = stubCaches()
    const env = { ENVIRONMENT: 'production', CF_VERSION_METADATA: { id: 'd1' } } as unknown as Env
    const waits: Promise<unknown>[] = []
    const ctx = { waitUntil: (p: Promise<unknown>) => void waits.push(p) }
    const render = () => Promise.resolve(new Response('page'))

    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date(2026, 4, 31))
      await withPageCache(new Request('https://berghald.is/thjonusta'), env, ctx, render)
      await Promise.all(waits)
      vi.setSystemTime(new Date(2026, 5, 1))
      await withPageCache(new Request('https://berghald.is/thjonusta'), env, ctx, render)
      await Promise.all(waits)
    } finally {
      vi.useRealTimers()
    }

    expect(store.size).toBe(2)
  })

  it('caches a page again under a new content version, with no fragment in the key', async () => {
    const store = stubCaches()
    const env = { ENVIRONMENT: 'production', CF_VERSION_METADATA: { id: 'd1' } } as unknown as Env
    const waits: Promise<unknown>[] = []
    const ctx = { waitUntil: (p: Promise<unknown>) => void waits.push(p) }
    const render = vi.fn(() => Promise.resolve(new Response('page')))

    try {
      for (const v of [7, 8, 8]) {
        version.current = v
        await withPageCache(new Request('https://berghald.is/thjonusta'), env, ctx, render)
        await Promise.all(waits)
      }
    } finally {
      version.current = 7
    }

    expect(render).toHaveBeenCalledTimes(2)
    expect(store.size).toBe(2)
    for (const key of store.keys()) expect(key).not.toContain('#')
  })

  it('ignores version params a visitor sends, so a key cannot be forged', async () => {
    const store = stubCaches()
    const env = { ENVIRONMENT: 'production', CF_VERSION_METADATA: { id: 'd1' } } as unknown as Env
    const waits: Promise<unknown>[] = []
    const ctx = { waitUntil: (p: Promise<unknown>) => void waits.push(p) }
    const render = vi.fn(() => Promise.resolve(new Response('page')))

    await withPageCache(new Request('https://berghald.is/?__v=1&__d=x&__s=y'), env, ctx, render)
    await Promise.all(waits)
    await withPageCache(new Request('https://berghald.is/'), env, ctx, render)

    expect(render).toHaveBeenCalledTimes(1)
    expect(store.size).toBe(1)
  })

  // A browser that kept a page would show it after a deploy, with its /assets files gone (#150).
  it.each([200, 404])(
    'tells the browser to revalidate a %i, rendered or from the cache',
    async (status) => {
      const store = stubCaches()
      const env = { ENVIRONMENT: 'production', CF_VERSION_METADATA: { id: 'd1' } } as unknown as Env
      const waits: Promise<unknown>[] = []
      const ctx = { waitUntil: (p: Promise<unknown>) => void waits.push(p) }
      const render = vi.fn(() => Promise.resolve(new Response('page', { status })))
      const get = () => withPageCache(new Request('https://berghald.is/'), env, ctx, render)

      const rendered = await get()
      await Promise.all(waits)
      const cached = await get()

      expect(render).toHaveBeenCalledTimes(1)
      for (const res of [rendered, cached]) {
        expect(res.status).toBe(status)
        expect(res.headers.get('cache-control')).toBe('private, no-cache')
        expect(await res.text()).toBe('page')
      }
      // The edge copy keeps its TTL: its key changes with every deploy.
      const [stored] = [...store.values()]
      expect(stored?.headers.get('cache-control')).toMatch(/^public, max-age=\d+$/)
    },
  )

  it('renders again after a deploy, so a cached page never outlives its assets', async () => {
    stubCaches()
    const waits: Promise<unknown>[] = []
    const ctx = { waitUntil: (p: Promise<unknown>) => void waits.push(p) }

    const bodies: string[] = []
    for (const id of ['d1', 'd2']) {
      const env = { ENVIRONMENT: 'production', CF_VERSION_METADATA: { id } } as unknown as Env
      const res = await withPageCache(new Request('https://berghald.is/'), env, ctx, () =>
        Promise.resolve(new Response(`built by ${id}`)),
      )
      await Promise.all(waits)
      bodies.push(await res.text())
    }

    expect(bodies).toEqual(['built by d1', 'built by d2'])
  })

  it('serves a 404 from the cache on the second request, for at most an hour', async () => {
    const store = stubCaches()
    const env = { ENVIRONMENT: 'production', CF_VERSION_METADATA: { id: 'd1' } } as unknown as Env
    const waits: Promise<unknown>[] = []
    const ctx = { waitUntil: (p: Promise<unknown>) => void waits.push(p) }
    const render = vi.fn(() => Promise.resolve(new Response('Ekki fannst', { status: 404 })))

    const first = await withPageCache(
      new Request('https://berghald.is/wp-login.php'),
      env,
      ctx,
      render,
    )
    await Promise.all(waits)
    const second = await withPageCache(
      new Request('https://berghald.is/wp-login.php'),
      env,
      ctx,
      render,
    )

    expect(render).toHaveBeenCalledTimes(1)
    expect(first.status).toBe(404)
    expect(second.status).toBe(404)
    const [stored] = [...store.values()]
    const maxAge = Number(/max-age=(\d+)/.exec(stored?.headers.get('cache-control') ?? '')?.[1])
    expect(maxAge).toBeGreaterThan(0)
    expect(maxAge).toBeLessThanOrEqual(3600)
  })

  it('does not cache redirects or server errors', async () => {
    const store = stubCaches()
    const env = { ENVIRONMENT: 'production', CF_VERSION_METADATA: { id: 'd1' } } as unknown as Env
    const waits: Promise<unknown>[] = []
    const ctx = { waitUntil: (p: Promise<unknown>) => void waits.push(p) }

    await withPageCache(new Request('https://berghald.is/a'), env, ctx, () =>
      Promise.resolve(new Response(null, { status: 301, headers: { location: '/b' } })),
    )
    await withPageCache(new Request('https://berghald.is/c'), env, ctx, () =>
      Promise.resolve(new Response('boom', { status: 500 })),
    )
    await Promise.all(waits)

    expect(store.size).toBe(0)
  })
})

describe('withPageCache on a locked site', () => {
  afterEach(() => {
    lock.locked = false
    lock.down = false
    vi.unstubAllGlobals()
  })

  const env = { ENVIRONMENT: 'production', CF_VERSION_METADATA: { id: 'd1' } } as unknown as Env
  const setup = () => {
    const store = stubCaches()
    const waits: Promise<unknown>[] = []
    const ctx = { waitUntil: (p: Promise<unknown>) => void waits.push(p) }
    const render = vi.fn(() => Promise.resolve(new Response('open')))
    const request = (path: string) =>
      withPageCache(new Request(`https://berghald.is${path}`), env, ctx, render)
    const get = async (path = '/') => {
      const res = await request(path)
      await Promise.all(waits)
      return [res.status, await res.text()]
    }
    return { store, render, request, get }
  }

  it('closes a cached page at once, stores nothing, and serves it again after unlock', async () => {
    const { store, render, get } = setup()
    expect(await get()).toEqual([200, 'open'])

    lock.locked = true
    expect(await get()).toEqual([503, 'closed'])
    expect(await get('/thjonusta')).toEqual([503, 'closed'])
    expect(store.size).toBe(1)

    lock.locked = false
    expect(await get()).toEqual([200, 'open'])
    expect(render).toHaveBeenCalledTimes(1)
  })

  it('closes a preview link too, and leaves Vefstjórn open', async () => {
    const { get } = setup()
    lock.locked = true
    expect(await get('/verkefni/a?forskodun=1.ab')).toEqual([503, 'closed'])
    expect(await get('/vefstjorn')).toEqual([200, 'open'])
  })

  it('serves but never caches while the lock cannot be read', async () => {
    const { store, render, request, get } = setup()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    lock.down = true
    expect(await get()).toEqual([200, 'open'])
    // Still not for the browser to keep.
    expect((await request('/')).headers.get('cache-control')).toBe('private, no-cache')
    expect(render).toHaveBeenCalledTimes(2)
    expect(store.size).toBe(0)
    expect(warn).toHaveBeenCalledTimes(2)
    warn.mockRestore()
  })
})

describe('withPageCache on the page behind an invite link', () => {
  afterEach(() => {
    lock.locked = false
    vi.unstubAllGlobals()
  })

  it.each([
    ['https://berghald.is/bod/abc', 'GET', 200, false],
    ['https://berghald.is/bod/abc', 'POST', 200, false],
    ['https://berghald.is/bod/abc.data', 'GET', 404, false],
    ['https://berghald.is/BOD/abc', 'GET', 503, false],
    // Routes match the decoded path, so these reach the invite page too.
    ['https://berghald.is/%62od/abc', 'GET', 200, false],
    ['https://berghald.is/b%4Fd/abc', 'GET', 200, false],
    ['https://berghald.is/bod/abc', 'GET', 200, true],
  ])(
    'renders %s (%s, %i, locked: %s) each time and lets nothing keep or index it',
    async (url, method, status, locked) => {
      const open = vi.fn()
      vi.stubGlobal('caches', { open })
      lock.locked = locked
      const env = { ENVIRONMENT: 'production', CF_VERSION_METADATA: { id: 'd1' } } as unknown as Env
      const render = vi.fn(() => Promise.resolve(new Response('page', { status })))

      const res = await withPageCache(
        new Request(url, { method }),
        env,
        { waitUntil: () => undefined },
        render,
      )

      expect(res.status).toBe(status)
      expect(await res.text()).toBe('page')
      expect(res.headers.get('cache-control')).toBe('private, no-store')
      expect(res.headers.get('x-robots-tag')).toBe('noindex')
      // Not `no-referrer`, which would send the form's Origin as "null" (React Router refuses it).
      expect(res.headers.get('referrer-policy')).toBe('strict-origin')
      expect(render).toHaveBeenCalledOnce()
      expect(open).not.toHaveBeenCalled()
    },
  )
})

describe('withPageCache with a preview token', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('skips the cache both ways and sends no-store and noindex, whatever the status', async () => {
    const open = vi.fn()
    vi.stubGlobal('caches', { open })
    const env = { ENVIRONMENT: 'production', CF_VERSION_METADATA: { id: 'd1' } } as unknown as Env
    const waits: Promise<unknown>[] = []
    const ctx = { waitUntil: (p: Promise<unknown>) => void waits.push(p) }

    for (const status of [200, 403]) {
      const res = await withPageCache(
        new Request('https://berghald.is/verkefni/a?forskodun=1.ab'),
        env,
        ctx,
        (req) => {
          expect(req.url).toBe('https://berghald.is/verkefni/a?forskodun=1.ab')
          return Promise.resolve(new Response('page', { status }))
        },
      )
      expect(res.status).toBe(status)
      expect(res.headers.get('cache-control')).toBe('private, no-store')
      expect(res.headers.get('x-robots-tag')).toBe('noindex')
    }
    expect(open).not.toHaveBeenCalled()
    expect(waits).toEqual([])
  })
})
