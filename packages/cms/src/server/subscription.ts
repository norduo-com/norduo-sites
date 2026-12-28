import type { Hono } from 'hono'

import type { CmsConfig } from '../define'
import type { SeenAnswer, SessionAnswer, SubscriptionView } from '../subscription'
import type { CmsBindings } from './bindings'

/** What the admin guard leaves for later routes. */
declare module 'hono' {
  interface ContextVariableMap {
    /** The address Access signed in; "" for a token without one (a service token). */
    userEmail: string
  }
}

/** Who is signed in on a local dev server, where there is no Access. `x-dev-user` overrides it. */
export const DEV_USER = 'admin@example.com'

const BILLING_TIMEOUT_MS = 5_000

/** A call to billing about this site, in the signed-in user's name. */
function askBilling(billing: Fetcher, path: string, email: string, method = 'GET') {
  // The host is never resolved: a service binding goes straight to the billing Worker.
  return billing.fetch(`https://billing${path}`, {
    method,
    headers: { 'x-user-email': email },
    signal: AbortSignal.timeout(BILLING_TIMEOUT_MS),
  })
}

/**
 * Vefstjórn's subscription routes. Without the `BILLING` binding there is no subscription
 * screen and nothing is called. Billing decides who is an administrator; anything that goes
 * wrong on the way counts as "not one".
 */
export function mountSubscription(
  app: Hono<{ Bindings: CmsBindings }>,
  config: CmsConfig,
  reportError?: (error: unknown) => void,
) {
  const site = encodeURIComponent(config.site.id)

  const failed = (error: unknown) => {
    console.warn('billing', error instanceof Error ? error.message : String(error))
    reportError?.(error)
  }

  /** Vefstjórn asks this as it opens, so it also tells billing the user was seen. */
  app.get('/admin/session', async (c) => {
    const billing = c.env.BILLING
    const email = c.get('userEmail')
    let seen: SeenAnswer = { role: null }
    if (billing && email) {
      try {
        const res = await askBilling(billing, `/sites/${site}/seen`, email, 'POST')
        if (!res.ok) throw new Error(`seen: HTTP ${String(res.status)}`)
        seen = await res.json<SeenAnswer>()
      } catch (error) {
        failed(error)
      }
    }
    const { role, welcome } = seen
    const billed = config.subscription === true
    return c.json({
      subscription: billed && role === 'admin',
      // A site without the screen has nowhere to send anyone to register a card.
      ...(welcome
        ? { welcome: { name: welcome.name, needsCard: billed && welcome.needsCard } }
        : {}),
    } satisfies SessionAnswer)
  })

  app.get('/admin/subscription', async (c) => {
    const billing = c.env.BILLING
    if (!config.subscription || !billing) return c.json({ error: 'Not found' }, 404)
    try {
      const res = await askBilling(billing, `/sites/${site}/billing`, c.get('userEmail'))
      if (res.status === 403) return c.json({ error: 'Forbidden' }, 403)
      // A client with users but no subscription yet; nothing is wrong.
      if (res.status === 404) return c.json({ error: 'Not found' }, 404)
      if (!res.ok) throw new Error(`billing: HTTP ${String(res.status)}`)
      return c.json(await res.json<SubscriptionView>())
    } catch (error) {
      failed(error)
      return c.json({ error: 'billingUnavailable' }, 502)
    }
  })
}
