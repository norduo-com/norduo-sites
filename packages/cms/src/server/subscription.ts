import type { Context, Hono } from 'hono'

import type { CmsConfig } from '../define'
import type { SubscriptionView, UserRole } from '../subscription'
import type { CmsBindings } from './bindings'
import { runMode } from './run-mode'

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

/** Where the dev server serves billing's card page (`createDevPayRoute`). */
export const DEV_PAY_PATH = '/__dev/pay'

/** A call to billing about this site, in the signed-in user's name. */
function askBilling(billing: Fetcher, path: string, email: string, method = 'GET', body?: unknown) {
  // The host is never resolved: a service binding goes straight to the billing Worker.
  return billing.fetch(`https://billing${path}`, {
    method,
    headers: {
      'x-user-email': email,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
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
    let role: UserRole | null = null
    if (billing && email) {
      try {
        const res = await askBilling(billing, `/sites/${site}/seen`, email, 'POST')
        if (!res.ok) throw new Error(`seen: HTTP ${String(res.status)}`)
        role = (await res.json<{ role: UserRole | null }>()).role
      } catch (error) {
        failed(error)
      }
    }
    return c.json({ subscription: config.subscription === true && role === 'admin' })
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

  /**
   * Makes a saved card primary or removes it. Billing checks that it is this client's and that
   * the change is allowed, and answers the subscription as it then is, or why not.
   */
  const changeCard = async (
    c: Context<{ Bindings: CmsBindings }>,
    method: 'POST' | 'DELETE',
    action = '',
  ) => {
    const billing = c.env.BILLING
    if (!config.subscription || !billing) return c.json({ error: 'Not found' }, 404)
    // Digits only: it becomes part of the address billing is asked at.
    const card = c.req.param('card') ?? ''
    if (!/^\d+$/.test(card)) return c.json({ error: 'notFound' }, 404)
    try {
      const res = await askBilling(
        billing,
        `/sites/${site}/cards/${card}${action}`,
        c.get('userEmail'),
        method,
      )
      if (res.status === 403) return c.json({ error: 'Forbidden' }, 403)
      if (res.status === 404 || res.status === 409) {
        const { error } = await res.json<{ error: string }>()
        console.warn('billing-card', error)
        return c.json({ error }, res.status)
      }
      if (!res.ok) throw new Error(`card: HTTP ${String(res.status)}`)
      return c.json(await res.json<SubscriptionView>())
    } catch (error) {
      failed(error)
      return c.json({ error: 'billingUnavailable' }, 502)
    }
  }

  // PUT and DELETE, so that no other site's form can send either.
  app.put('/admin/subscription/cards/:card/primary', (c) => changeCard(c, 'POST', '/primary'))
  app.delete('/admin/subscription/cards/:card', (c) => changeCard(c, 'DELETE'))

  /**
   * A link to the card page, for "Bæta við korti". The page sends the person back to the screen
   * they asked from, so `returnTo` must be on this site.
   */
  app.post('/admin/subscription/card-link', async (c) => {
    const billing = c.env.BILLING
    if (!config.subscription || !billing) return c.json({ error: 'Not found' }, 404)
    const body: unknown = await c.req.json().catch(() => null)
    const returnTo = (body as { returnTo?: unknown } | null)?.returnTo
    const here = new URL(c.req.url)
    const target = typeof returnTo === 'string' ? URL.parse(returnTo) : null
    if (target?.origin !== here.origin) return c.json({ error: 'Bad request' }, 400)
    target.search = ''
    target.hash = ''

    try {
      const res = await askBilling(
        billing,
        `/sites/${site}/card-link`,
        c.get('userEmail'),
        'POST',
        { returnTo: target.toString() },
      )
      if (res.status === 403) return c.json({ error: 'Forbidden' }, 403)
      if (!res.ok) throw new Error(`card-link: HTTP ${String(res.status)}`)
      const link = await res.json<{ base: string | null; path: string }>()
      // Without an address of its own, billing's page is only served by a local dev server.
      const base =
        link.base ??
        (runMode(c.env, c.req.url) === 'development' && c.env.BILLING_PAY
          ? `${here.origin}${DEV_PAY_PATH}`
          : null)
      if (!base) throw new Error('card-link: billing has no public address')
      return c.json({ url: `${base.replace(/\/$/, '')}${link.path}` })
    } catch (error) {
      failed(error)
      return c.json({ error: 'billingUnavailable' }, 502)
    }
  })
}
