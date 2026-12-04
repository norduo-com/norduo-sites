import { contentVersion, PREVIEW_PARAM } from '@norduo/cms/server'

import { seasonOf } from '../app/seasons'

/**
 * Edge cache for rendered pages.
 * The cache key includes the content version, which goes up on every save or delete in
 * Vefstjórn, so any change makes every page re-render on its next visit, in every
 * data centre – no purge list to maintain.
 * It also includes the deployed Worker version: a deploy replaces the hashed /assets files,
 * so a page cached before it would point at CSS and JS that no longer exist.
 * And the current season: Þjónusta and the home page list services in season first, so the
 * order changes when the season turns, with no save in Vefstjórn.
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
 * A page opened with a preview token (Forskoða): never read from or written to the cache, never
 * stored by a browser or proxy, and never indexed, whatever the status (a bad token's 403 too).
 */
async function renderPreview(
  request: Request,
  render: (request: Request) => Promise<Response>,
): Promise<Response> {
  const response = await render(request)
  // Responses from the renderer may have immutable headers.
  const copy = new Response(response.body, response)
  copy.headers.set('cache-control', 'private, no-store')
  copy.headers.set('x-robots-tag', 'noindex')
  return copy
}

export async function withPageCache(
  request: Request,
  env: Env,
  ctx: { waitUntil: (promise: Promise<unknown>) => void },
  render: (request: Request) => Promise<Response>,
): Promise<Response> {
  const url = new URL(request.url)
  if (request.method === 'GET' && url.searchParams.has(PREVIEW_PARAM))
    return renderPreview(request, render)
  const cacheable =
    request.method === 'GET' &&
    env.ENVIRONMENT === 'production' &&
    !BYPASS.some((p) => url.pathname.startsWith(p))
  if (!cacheable) return render(request)

  const version = await contentVersion(env.DB).catch(() => 'none')
  const deploy = env.CF_VERSION_METADATA.id
  const page = cacheUrl(url)
  const season = seasonOf(new Date())
  const key = new Request(`${page.href}#v=${version}&d=${deploy}&s=${season}`)
  const cache = await caches.open('pages')

  const hit = await cache.match(key)
  if (hit) return hit

  // Rendered from the same URL as the key, so a cached page never depends on a dropped param.
  const response = await render(page.href === url.href ? request : new Request(page, request))
  if (response.ok && !response.headers.has('set-cookie')) {
    const copy = new Response(response.clone().body, response)
    copy.headers.set('cache-control', 'public, max-age=86400')
    ctx.waitUntil(cache.put(key, copy))
  }
  return response
}
