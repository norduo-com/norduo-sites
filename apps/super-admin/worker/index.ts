/*
 * The super admin's own Worker: it serves the built app and passes `/api/*` on to billing's
 * `Admin` entrypoint. It decides nothing about who may see what: billing checks the Access
 * token on every request. What only this Worker can tell is where a change was sent from.
 */
export interface Env {
  ASSETS: Fetcher
  BILLING: Fetcher
}

const READ_TIMEOUT_MS = 10_000
/** A change waits for several calls to Cloudflare Access and one email. */
const WRITE_TIMEOUT_MS = 60_000
const ACCESS_HEADER = 'cf-access-jwt-assertion'
const WRITES = new Set(['POST', 'PATCH', 'DELETE'])

/**
 * Whether the app itself sent the request. Access signs a browser in with a cookie, which it
 * sends along from any website, so a change must show where it came from.
 */
const fromTheApp = (request: Request, url: URL) =>
  request.headers.get('origin') === url.origin &&
  (request.headers.get('sec-fetch-site') ?? 'same-origin') === 'same-origin' &&
  // A form can't send this, and a script elsewhere would have to ask first.
  (request.headers.get('content-type') ?? '').startsWith('application/json')

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request)
    const writes = WRITES.has(request.method)
    if (request.method !== 'GET' && !writes) {
      return new Response(null, { status: 405, headers: { allow: ['GET', ...WRITES].join(', ') } })
    }
    if (writes && !fromTheApp(request, url)) {
      console.warn('adminBilling', 'cross_site')
      return Response.json({ error: 'Forbidden' }, { status: 403 })
    }

    // Only the token goes on: nothing else a browser sends can matter to billing.
    const token = request.headers.get(ACCESS_HEADER)
    try {
      return await env.BILLING.fetch(
        `https://billing/admin/${url.pathname.slice('/api/'.length)}${url.search}`,
        {
          method: request.method,
          headers: {
            ...(token ? { [ACCESS_HEADER]: token } : {}),
            ...(writes ? { 'content-type': 'application/json' } : {}),
          },
          body: writes ? await request.text() : undefined,
          signal: AbortSignal.timeout(writes ? WRITE_TIMEOUT_MS : READ_TIMEOUT_MS),
        },
      )
    } catch (error) {
      console.warn('adminBilling', error instanceof Error ? error.name : 'Error')
      return Response.json({ error: 'Unavailable' }, { status: 502 })
    }
  },
} satisfies ExportedHandler<Env>
