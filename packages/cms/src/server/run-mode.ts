/**
 * The one place that reads `ENVIRONMENT`. Development mode turns off the Cloudflare Access check
 * and the page cache and lets the local-only shortcuts run (fake Turnstile, dev signing secret,
 * Worker-side video PUT, content reset), so it must never apply to a deployed Worker.
 */

export type RunMode = 'development' | 'production'

/**
 * Hosts a local `wrangler dev` / `vite preview` / e2e run is reached on. `URL.hostname` keeps the
 * brackets of an IPv6 address; CI's server listens on IPv6 only, so the e2e seed arrives as [::1].
 */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

const isLocalHost = (host: string) => LOCAL_HOSTS.has(host.toLowerCase())

/** The hostname of a request URL, or null when it doesn't parse. */
function hostnameOf(url: string): string | null {
  try {
    return new URL(url).hostname
  } catch {
    return null
  }
}

/**
 * Development only when `ENVIRONMENT` is exactly "development" and, when a request URL is given,
 * its host is local: anything else (missing, misspelled, "prod", development on berghald.is) is
 * production. Without a URL only the value is checked, so pass one wherever a request is at hand.
 */
export function runMode(env: { ENVIRONMENT?: string }, requestUrl?: string): RunMode {
  if (env.ENVIRONMENT !== 'development') return 'production'
  if (requestUrl === undefined) return 'development'
  const host = hostnameOf(requestUrl)
  return host !== null && isLocalHost(host) ? 'development' : 'production'
}

/**
 * `env` with `ENVIRONMENT` forced to "production" when development mode is refused for this
 * request, so every later `runMode(env)` in the request agrees. Returns `env` itself otherwise.
 */
export function guardRunMode<E extends { ENVIRONMENT?: string }>(env: E, requestUrl: string): E {
  const refused = env.ENVIRONMENT === 'development' && runMode(env, requestUrl) === 'production'
  return refused ? { ...env, ENVIRONMENT: 'production' } : env
}
