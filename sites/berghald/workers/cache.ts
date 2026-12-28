import { lockedResponse, PREVIEW_PARAM, runMode, siteState } from '@norduo/cms/server'

import { INVITE_SEGMENT } from '../app/invite-path'
import { seasonOf } from '../app/seasons'
import { lockedPage } from './locked'

/**
 * Edge cache for rendered pages.
 * The cache key includes the content version, which goes up on every save or delete in
 * Vefstjórn, so any change makes every page re-render on its next visit, in every
 * data centre – no purge list to maintain.
 * It also includes the deployed Worker version: a deploy replaces the hashed /assets files,
 * so a page cached before it would point at CSS and JS that no longer exist.
 * And the current season: Þjónusta and the home page list services in season first, so the
 * order changes when the season turns, with no save in Vefstjórn.
 *
 * A locked site (docs/ops.md, Lock a site) is answered before the cache is looked at, and the
 * answer is never stored, so lock and unlock both show on the next request.
 */

const BYPASS = ['/vefstjorn', '/api/']

/**
 * Query params a cached response may depend on: React Router's own (`_routes` and `index` on
 * `.data` requests, `paths` and `version` on `/__manifest`). The site reads none itself.
 */
const KEPT_PARAMS = ['_routes', 'index', 'paths', 'version']

/**
 * The URL a page is cached under and rendered from: other params (utm_*, fbclid, a random
 * `?x=`) are dropped and the rest sorted, so they can't force a fresh render each time.
 */
export function cacheUrl(url: URL): URL {
  const out = new URL(url.pathname, url.origin)
  for (const [k, v] of url.searchParams) if (KEPT_PARAMS.includes(k)) out.searchParams.append(k, v)
  out.searchParams.sort()
  return out
}

/**
 * How long a page stays cached. A 404 gets a short one, so a bot probing made-up URLs costs one
 * render an hour, not one per request (SSR plus D1 reads on a 10 ms CPU budget). Redirects (3xx)
 * stay uncached: they are rare and cheap, and a cached one would outlive the slug change that
 * caused it for as long as its TTL.
 */
const PAGE_TTL = 86400
const NOT_FOUND_TTL = 3600

/**
 * What browsers are told: ask again before using a stored copy. Only the edge may keep a page,
 * because only its key carries the deploy version; a browser that kept one would show it after a
 * deploy, linking /assets files that are gone. Set on every response, cache hits too: on a hit
 * the zone's Browser Cache TTL raises a short max-age to its own.
 */
const BROWSER_CACHE_CONTROL = 'private, no-cache'

function forBrowser(response: Response): Response {
  // Responses from the renderer or the cache may have immutable headers.
  const copy = new Response(response.body, response)
  copy.headers.set('cache-control', BROWSER_CACHE_CONTROL)
  return copy
}

/**
 * The cache key: the page URL plus the versions the response depends on, as query params.
 * They go in the query, not the fragment: the Cache API may ignore a fragment, and then every
 * version would share one entry. `cacheUrl` drops any `__`-prefixed param a visitor sends, so
 * these can't clash with, or be forged by, a real request.
 */
function versionedUrl(
  page: URL,
  parts: { version: number; deploy: string; season: string },
): string {
  const key = new URL(page)
  key.searchParams.set('__v', String(parts.version))
  key.searchParams.set('__d', parts.deploy)
  key.searchParams.set('__s', parts.season)
  return key.href
}

/** The page behind an invite link: the token is in its path. */
const INVITE_PATH = new RegExp(`^/${INVITE_SEGMENT}/`, 'i')

/**
 * A page for one person: never read from or written to the cache, never stored by a browser or
 * proxy, and never indexed, whatever the status (a bad preview token's 403 too).
 */
async function renderPrivate(
  request: Request,
  render: (request: Request) => Promise<Response>,
  extra: Record<string, string> = {},
): Promise<Response> {
  const response = await render(request)
  // Responses from the renderer may have immutable headers.
  const copy = new Response(response.body, response)
  copy.headers.set('cache-control', 'private, no-store')
  copy.headers.set('x-robots-tag', 'noindex')
  for (const [name, value] of Object.entries(extra)) copy.headers.set(name, value)
  return copy
}

export async function withPageCache(
  request: Request,
  env: Env,
  ctx: { waitUntil: (promise: Promise<unknown>) => void },
  render: (request: Request) => Promise<Response>,
): Promise<Response> {
  const url = new URL(request.url)
  // One read for the lock and the cache key. If it fails, the site counts as open (a D1 blip
  // must not close it), and the page is not cached, so no entry can be out of step with the lock.
  const state = await siteState(env.DB).catch((error: unknown) => {
    console.warn('site state read failed', String(error))
    return null
  })
  if (state?.locked) {
    const closed = await lockedResponse(request, () => lockedPage(request, env))
    if (closed) return closed
  }
  // The path carries the token, so no other request may learn it from a referrer. Not
  // `no-referrer`: that sends the form's own Origin as "null", which React Router refuses.
  if (INVITE_PATH.test(url.pathname))
    return renderPrivate(request, render, { 'referrer-policy': 'strict-origin' })
  // A page opened with a preview token (Forskoða).
  if (request.method === 'GET' && url.searchParams.has(PREVIEW_PARAM))
    return renderPrivate(request, render)
  const cacheable =
    request.method === 'GET' &&
    runMode(env, request.url) === 'production' &&
    !BYPASS.some((p) => url.pathname.startsWith(p))
  if (!cacheable) return render(request)
  if (!state) return forBrowser(await render(request))

  const version = state.contentVersion
  const deploy = env.CF_VERSION_METADATA.id
  const page = cacheUrl(url)
  const season = seasonOf(new Date())
  const key = new Request(versionedUrl(page, { version, deploy, season }))
  const cache = await caches.open('pages')

  const hit = await cache.match(key)
  if (hit) return forBrowser(hit)

  // Rendered from the same URL as the key, so a cached page never depends on a dropped param.
  const response = await render(page.href === url.href ? request : new Request(page, request))
  const ttl = response.ok ? PAGE_TTL : response.status === 404 ? NOT_FOUND_TTL : 0
  if (ttl > 0 && !response.headers.has('set-cookie')) {
    const copy = new Response(response.clone().body, response)
    copy.headers.set('cache-control', `public, max-age=${String(ttl)}`)
    ctx.waitUntil(cache.put(key, copy))
  }
  return forBrowser(response)
}
