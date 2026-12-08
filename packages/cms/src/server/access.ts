import { decode, verifyWithJwks } from 'hono/jwt'
import type { HonoJsonWebKey } from 'hono/utils/jwt/jws'

/**
 * Cloudflare Access puts a signed JWT in `cf-access-jwt-assertion` on every request it lets
 * through. Checking only that the header exists would trust anyone who reaches the Worker
 * another way, so the signature, audience, issuer and expiry are verified against the
 * team's public certs.
 * https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/
 */

export interface AccessSettings {
  /** e.g. "norduo.cloudflareaccess.com" */
  teamDomain: string
  /** The Access application's AUD tag. */
  aud: string
}

const CERTS_TTL_MS = 60 * 60 * 1000
/** Access rotates keys; an unknown `kid` refetches, at most this often. */
const REFRESH_MIN_MS = 60 * 1000

/** A certs fetch that takes longer than this is given up on. */
export const CERTS_TIMEOUT_MS = 5_000

interface CachedCerts {
  keys: HonoJsonWebKey[]
  fetchedAt: number
  /** When the last refresh failed, so an outage is retried once a minute, not on every request. */
  failedAt?: number
}

const certsCache = new Map<string, CachedCerts>()

/** Thrown when there are no keys to verify against; already logged and reported. */
class CertsUnavailable extends Error {}

/**
 * The team's public keys. When a refresh fails the keys already held are kept and served
 * (stale-if-error); with none ever loaded it throws, so verification fails closed.
 */
async function certs(
  teamDomain: string,
  kid: string | undefined,
  reportError: ((error: unknown) => void) | undefined,
): Promise<HonoJsonWebKey[]> {
  const cached = certsCache.get(teamDomain)
  const now = Date.now()
  const age = cached ? now - cached.fetchedAt : Infinity
  const known = cached?.keys.some((k) => k.kid === kid) ?? false
  if (cached && age < CERTS_TTL_MS && (known || age < REFRESH_MIN_MS)) return cached.keys
  if (cached?.failedAt !== undefined && now - cached.failedAt < REFRESH_MIN_MS) {
    if (cached.keys.length > 0) return cached.keys
    // No keys were ever loaded and the last try failed under a minute ago: don't try, or
    // report, again yet.
    console.warn('accessCerts', 'unavailable, retrying later')
    throw new CertsUnavailable('Access certs unavailable')
  }

  try {
    const res = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`, {
      signal: AbortSignal.timeout(CERTS_TIMEOUT_MS),
    })
    if (!res.ok) throw new Error(`Access certs: HTTP ${res.status}`)
    const { keys } = await res.json<{ keys: HonoJsonWebKey[] }>()
    certsCache.set(teamDomain, { keys, fetchedAt: now })
    return keys
  } catch (error) {
    // A certs outage must not look like a bad token: log it under its own code, and report it.
    console.warn('accessCerts', error instanceof Error ? error.message : String(error))
    reportError?.(error)
    // With no keys held, an empty entry still records the failure.
    certsCache.set(teamDomain, { keys: [], fetchedAt: 0, ...cached, failedAt: now })
    if (!cached || cached.keys.length === 0) throw new CertsUnavailable('Access certs unavailable')
    return cached.keys
  }
}

/**
 * Returns the editor's email for a valid Access token, or null. Never throws. Every failure
 * is logged with a short code (`accessToken`, `accessCerts`); only the certs failure goes to
 * `reportError` (Sentry). A token is never logged, and neither is a library message, since
 * those can quote it.
 */
export async function verifyAccessJwt(
  token: string | undefined,
  settings: AccessSettings,
  reportError?: (error: unknown) => void,
): Promise<string | null> {
  if (!token) return null
  let keys: HonoJsonWebKey[]
  try {
    const { header } = decode(token)
    keys = await certs(settings.teamDomain, header.kid, reportError)
  } catch (error) {
    if (!(error instanceof CertsUnavailable)) console.warn('accessToken', errorName(error))
    return null
  }
  try {
    const payload = await verifyWithJwks(token, {
      keys,
      allowedAlgorithms: ['RS256'],
      verification: { iss: `https://${settings.teamDomain}`, aud: settings.aud },
    })
    return typeof payload.email === 'string' ? payload.email : ''
  } catch (error) {
    console.warn('accessToken', errorName(error))
    return null
  }
}

const errorName = (error: unknown) => (error instanceof Error ? error.name : 'Error')
