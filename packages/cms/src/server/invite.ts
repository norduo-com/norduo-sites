import type { InviteRenewal, InviteView } from '../subscription'

/*
 * The page behind an invite link (`/bod/<token>` on the site) asks billing about it. It takes
 * no user: whoever has the link was sent it. The token never goes into a log.
 */

/** What billing puts in a link; anything else is a broken one and isn't asked about. */
const TOKEN = /^[0-9a-f]{32}$/

const READ_TIMEOUT_MS = 5_000
/** A new link opens Access and sends an email before billing answers. */
const RENEW_TIMEOUT_MS = 60_000

interface InviteRequest {
  billing: Fetcher
  siteId: string
  token: string
  reportError?: (error: unknown) => void
}

async function ask<T>(
  { billing, siteId, token, reportError }: InviteRequest,
  path: string,
  init: { method: 'GET' | 'POST'; timeout: number },
): Promise<T | null> {
  try {
    // The host is never resolved: a service binding goes straight to the billing Worker.
    const res = await billing.fetch(
      `https://billing/sites/${encodeURIComponent(siteId)}/invites/${token}${path}`,
      { method: init.method, signal: AbortSignal.timeout(init.timeout) },
    )
    if (!res.ok) throw new Error(`invite: HTTP ${String(res.status)}`)
    return await res.json<T>()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.warn('billing', message.replaceAll(token, '[token]'))
    reportError?.(error)
    return null
  }
}

/** What has become of the link; null when billing couldn't be asked. */
export async function readInvite(request: InviteRequest): Promise<InviteView | null> {
  if (!TOKEN.test(request.token)) return { state: 'invalid' }
  return ask<InviteView>(request, '', { method: 'GET', timeout: READ_TIMEOUT_MS })
}

/** Asks for a new link in place of one that ran out. */
export async function requestNewInvite(request: InviteRequest): Promise<InviteRenewal> {
  if (!TOKEN.test(request.token)) return { state: 'invalid' }
  const answer = await ask<InviteRenewal>(request, '/renew', {
    method: 'POST',
    timeout: RENEW_TIMEOUT_MS,
  })
  return answer ?? { state: 'failed' }
}
