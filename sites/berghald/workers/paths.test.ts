// @vitest-environment node
import { lockedResponse, matchesRoute } from '@norduo/cms/server'
import type { Config } from '@react-router/dev/config'
import type { RouteConfigEntry } from '@react-router/dev/routes'
import { createRequestHandler, type ServerBuild } from 'react-router'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import routes from '../app/routes'
import siteConfig from '../react-router.config'
import { withPageCache } from './cache'

/*
 * The Worker's path checks against React Router itself: the request handler that serves the site,
 * over the site's own route table and router config. What it does with a path is the expected
 * answer.
 */

// A basename or a future flag can change how the router matches, so the test takes the site's.
const config: Config = siteConfig

vi.mock('@norduo/cms/server', async (original) => ({
  ...(await original<object>()),
  siteState: () => Promise.resolve({ contentVersion: 1, locked: false }),
}))

/** Paths of the routes whose loader the last request ran. */
const loaded: (string | undefined)[] = []

function serverBuild(entries: readonly RouteConfigEntry[]): ServerBuild {
  const manifest: Record<string, object> = {}
  const add = (entry: Omit<RouteConfigEntry, 'file'>, id: string, parentId?: string) => {
    const loader = () => {
      loaded.push(entry.path)
      return null
    }
    const module = { default: () => null, loader }
    manifest[id] = { id, parentId, path: entry.path, index: entry.index, module }
    for (const child of entry.children ?? []) {
      add(child, child.id ?? child.file.replace(/\.tsx?$/, ''), id)
    }
  }
  add({ path: '', children: [...entries] }, 'root')
  return {
    routes: manifest,
    assets: { version: 'built', routes: {} },
    entry: { module: { default: () => new Response('document') } },
    routeDiscovery: { mode: 'lazy', manifestPath: '/__manifest' },
    basename: config.basename ?? '/',
    future: config.future ?? {},
    ssr: true,
    prerender: [],
  } as unknown as ServerBuild
}

const router = createRequestHandler(serverBuild(routes), 'production')

/** What the router does with a path: Vefstjórn, its route manifest, or anything else. */
async function served(path: string): Promise<'admin' | 'manifest' | 'other'> {
  loaded.length = 0
  const response = await router(new Request(`https://berghald.is${path}`))
  // A manifest request for another build is told to reload.
  if (response.headers.has('x-remix-reload-document')) return 'manifest'
  return loaded.includes('vefstjorn/*') ? 'admin' : 'other'
}

/** Whether the page cache stores the answer to a path. */
async function stored(path: string) {
  const put = vi.fn(() => Promise.resolve())
  vi.stubGlobal('caches', {
    open: () => Promise.resolve({ match: () => Promise.resolve(undefined), put }),
  })
  const env = { ENVIRONMENT: 'production', CF_VERSION_METADATA: { id: 'd1' } } as unknown as Env
  await withPageCache(
    new Request(`https://berghald.is${path}`),
    env,
    { waitUntil: () => undefined },
    () => Promise.resolve(new Response('page')),
  )
  vi.unstubAllGlobals()
  return put.mock.calls.length > 0
}

const PATHS = [
  '/',
  '/en',
  '/thjonusta',
  '/verkefni/a',
  '/en/projects/service/a',
  '/sitemap.xml',
  '/llms.txt',
  '/no-such-page',
  '/vefstjorn',
  '/vefstjorn/team/a',
  '/vefstjornx',
  '/__manifest',
]

const encode = (char: string) => `%${char.charCodeAt(0).toString(16).padStart(2, '0')}`

/** Ways of writing one path: letter case, escapes, slashes and the data-request suffix. */
function spellings(path: string) {
  const first = /[a-z]/.exec(path)?.[0] ?? ''
  const encoded = path.replace(first, first && encode(first))
  return [
    path,
    path.toUpperCase(),
    path.replace(first, first.toUpperCase()),
    encoded,
    encoded.replace('%', '%25'),
    path.replace('s', '%C5%BF'),
    `${path}/`,
    `${path}//`,
    `/${path}`,
    `${path}x`,
    `${path}%2Fx`,
    `${path}/%zz`,
    `${encoded}/%zz`,
    `${path}.data`,
    `${path}/_.data`,
    `${path}.DATA`,
    `${path}%2Edata`,
    `${encoded}.data`,
  ]
}

const SPELLINGS = [...new Set(PATHS.flatMap(spellings))]

describe('path checks against the router', () => {
  // The router warns about escapes it can't decode; some spellings have them on purpose.
  beforeAll(() => void vi.spyOn(console, 'warn').mockImplementation(() => undefined))
  afterAll(() => vi.restoreAllMocks())

  it('has a router that serves Vefstjórn, its manifest and other paths', async () => {
    expect(await served('/vefstjorn')).toBe('admin')
    expect(await served('/__manifest')).toBe('manifest')
    expect(await served('/thjonusta')).toBe('other')
  })

  it.each(SPELLINGS)('agrees with the router on %s', async (path) => {
    const kind = await served(path)
    const admin = kind === 'admin'
    expect(matchesRoute(new URL(`https://berghald.is${path}`).pathname, ['vefstjorn/*'])).toBe(
      admin,
    )

    // Locked, only what the router serves as Vefstjórn or as its manifest stays open.
    const locked = await lockedResponse(new Request(`https://berghald.is${path}`), () =>
      Promise.resolve('closed'),
    )
    expect(locked === null).toBe(kind !== 'other')

    // None of these is under /api, so only Vefstjórn skips the cache.
    expect(await stored(path)).toBe(!admin)
  })
})
