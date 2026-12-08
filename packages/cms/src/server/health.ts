/**
 * Deep health check: `GET /health?deep=1` proves the Worker can reach D1 and R2, not just that
 * it runs. Cached for a minute in the Cache API, so a monitor (or anyone) polling it can't drain
 * the free tier's D1 and R2 budgets.
 */

/** R2 key that is looked up and never written: a missing object is fine, an error is not. */
const SENTINEL_KEY = '.health'

const TTL_SECONDS = 60

export type HealthFailure = 'd1' | 'r2'

export interface DeepHealth {
  status: 200 | 503
  body: { ok: true } | { ok: false; failed: HealthFailure }
}

/** Runs `select 1` on D1 and an R2 `head`; names the first dependency that throws. */
export async function checkDependencies(env: {
  DB: D1Database
  MEDIA: R2Bucket
}): Promise<DeepHealth> {
  try {
    await env.DB.prepare('select 1').first()
  } catch {
    return { status: 503, body: { ok: false, failed: 'd1' } }
  }
  try {
    await env.MEDIA.head(SENTINEL_KEY)
  } catch {
    return { status: 503, body: { ok: false, failed: 'r2' } }
  }
  return { status: 200, body: { ok: true } }
}

/** Like `checkDependencies`, answered from the Cache API for 60 s after a check. */
export async function cachedDeepHealth(
  url: URL,
  env: { DB: D1Database; MEDIA: R2Bucket },
  waitUntil: (promise: Promise<unknown>) => void,
): Promise<Response> {
  // Keyed by path only, so a monitor's cache-busting params can't force a fresh check.
  const key = new Request(new URL(`${url.pathname}?deep=1`, url.origin))
  const cache = typeof caches === 'undefined' ? null : await caches.open('health')

  const hit = await cache?.match(key)
  if (hit) return hit

  const { status, body } = await checkDependencies(env)
  const response = Response.json(body, {
    status,
    headers: { 'cache-control': `public, max-age=${String(TTL_SECONDS)}` },
  })
  if (cache) waitUntil(cache.put(key, response.clone()))
  return response
}
