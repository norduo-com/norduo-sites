/*
 * The super admin's own Worker: it serves the built app and passes `/api/*` on to billing's
 * `Admin` entrypoint. It decides nothing about who may see what: billing checks the Access
 * token on every request.
 */
export interface Env {
  ASSETS: Fetcher
  BILLING: Fetcher
}

const BILLING_TIMEOUT_MS = 10_000
const ACCESS_HEADER = 'cf-access-jwt-assertion'

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request)
    // The super admin only reads.
    if (request.method !== 'GET') {
      return new Response(null, { status: 405, headers: { allow: 'GET' } })
    }

    // Only the token goes on: nothing else a browser sends can matter to billing.
    const token = request.headers.get(ACCESS_HEADER)
    try {
      return await env.BILLING.fetch(
        `https://billing/admin/${url.pathname.slice('/api/'.length)}${url.search}`,
        {
          headers: token ? { [ACCESS_HEADER]: token } : {},
          signal: AbortSignal.timeout(BILLING_TIMEOUT_MS),
        },
      )
    } catch (error) {
      console.warn('adminBilling', error instanceof Error ? error.name : 'Error')
      return Response.json({ error: 'Unavailable' }, { status: 502 })
    }
  },
} satisfies ExportedHandler<Env>
