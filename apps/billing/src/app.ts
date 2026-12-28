import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1'
import { Hono } from 'hono'
import { z } from 'zod'

import { releaseAbandoned } from './card'
import { makeLink } from './card-link'
import { inCopenhagen } from './dates'
import { charges, clients, clientUsers, paymentMethods, subscriptions } from './db/schema'
import type { Env } from './env'
import { gatewayFor } from './gateway'
import { emptySummary } from './job/context'
import { mayCharge, outsideFrom } from './job/daily'
import { retryNow } from './job/retry'
import { isPending, needsAttention, stateOf, subscriptionView } from './view'

export type { Env } from './env'

/**
 * The site's Worker says who is signed in: it has checked their Access token, and only a
 * Worker with a service binding can reach billing at all.
 */
export const USER_HEADER = 'x-user-email'

const email = z.email().max(254).toLowerCase()

/**
 * The signed-in user's row for the site's client, or undefined. An invite that expired before
 * its first sign-in makes nobody a user.
 */
async function userOf(db: DrizzleD1Database, site: string, address: string | undefined) {
  const parsed = email.safeParse(address)
  if (!parsed.success) return undefined
  const [row] = await db
    .select({ user: clientUsers, client: clients })
    .from(clientUsers)
    .innerJoin(clients, eq(clients.id, clientUsers.clientId))
    .where(and(eq(clients.siteId, site), eq(clientUsers.email, parsed.data)))
  if (row?.user.status === 'invited') {
    const expires = row.user.inviteExpiresAt
    if (expires && expires < new Date().toISOString()) return undefined
  }
  return row
}

/**
 * Billing's private routes, for Vefstjórn: only a Worker with a service binding reaches them
 * (`index.ts`). The public face is the card page (`pay/app.ts`), which has none of these paths.
 */
export const app = new Hono<{ Bindings: Env }>()

/** Whether the client's menu shows its red dot, without working out the whole subscription. */
async function attentionOf(db: DrizzleD1Database, clientId: number): Promise<boolean> {
  const [subscription] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.clientId, clientId))
  if (!subscription) return false
  const [cards, unpaid] = await db.batch([
    db
      .select({ id: paymentMethods.id })
      .from(paymentMethods)
      .where(and(eq(paymentMethods.clientId, clientId), isNull(paymentMethods.removedAt))),
    // The same charge the screen calls owed.
    db
      .select({ status: charges.status, tryStartedAt: charges.tryStartedAt })
      .from(charges)
      .where(and(eq(charges.clientId, clientId), inArray(charges.status, ['failed', 'pending'])))
      .orderBy(desc(charges.periodStart))
      .limit(1),
  ])
  const failing = subscription.failedSince !== null
  return needsAttention(stateOf(subscription, cards.length > 0), {
    failing,
    pending: failing && unpaid.some(isPending),
  })
}

/**
 * Records that a user was in Vefstjórn just now, which also accepts their invite, and answers
 * with their role, and for an administrator whether the subscription needs them.
 */
app.post('/sites/:site/seen', async (c) => {
  const db = drizzle(c.env.DB)
  const found = await userOf(db, c.req.param('site'), c.req.header(USER_HEADER))
  if (!found) return c.json({ role: null })
  await db
    .update(clientUsers)
    .set({ lastSeenAt: new Date().toISOString(), status: 'active' })
    .where(eq(clientUsers.id, found.user.id))
  return c.json({
    role: found.user.role,
    attention: found.user.role === 'admin' && (await attentionOf(db, found.client.id)),
  })
})

/**
 * "Reyna greiðslu aftur": charges what is owed now. Administrators only. The invoice and the
 * receipt follow with the next daily run, as for a payment on the card page.
 */
app.post('/sites/:site/retry', async (c) => {
  const db = drizzle(c.env.DB)
  const found = await userOf(db, c.req.param('site'), c.req.header(USER_HEADER))
  if (found?.user.role !== 'admin') return c.json({ error: 'Forbidden' }, 403)
  // Money is asked for only while the daily job is on, as for the webhook: a payment the bank
  // decides later is followed up, and gets its invoice and receipt, only then.
  const outside = mayCharge(c.env) ? outsideFrom(c.env) : null
  if (!outside || Array.isArray(outside)) return c.json({ error: 'Unavailable' }, 503)
  const result = await retryNow(
    {
      db,
      day: inCopenhagen(new Date()).day,
      now: () => new Date(),
      charges: outside.charges,
      summary: emptySummary(false),
    },
    found.client.id,
    found.user.email,
  )
  return c.json({ result })
})

/** The subscription as Vefstjórn shows it. Administrators only. */
app.get('/sites/:site/billing', async (c) => {
  const db = drizzle(c.env.DB)
  const found = await userOf(db, c.req.param('site'), c.req.header(USER_HEADER))
  if (found?.user.role !== 'admin') return c.json({ error: 'Forbidden' }, 403)
  const [subscription] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.clientId, found.client.id))
  if (!subscription) return c.json({ error: 'Not found' }, 404)
  return c.json(await subscriptionView(db, found.client, subscription))
})

const cardLinkBody = z.object({
  /** Where the card page sends the person back to: Áskrift, on the site that asked. */
  returnTo: z.url({ protocol: /^https?$/ }).max(2048),
})

/**
 * A 15-minute link to the card page for the signed-in administrator. It answers with the page's
 * address in two parts: `base` (null where the site serves the page itself, local dev only) and
 * `path`.
 */
app.post('/sites/:site/card-link', async (c) => {
  const db = drizzle(c.env.DB)
  const found = await userOf(db, c.req.param('site'), c.req.header(USER_HEADER))
  if (found?.user.role !== 'admin') return c.json({ error: 'Forbidden' }, 403)
  const body = cardLinkBody.safeParse(await c.req.json().catch(() => null))
  if (!body.success) return c.json({ error: 'Bad request' }, 400)
  const secret = c.env.LINK_SECRET
  // No provider, no card page: the button would lead nowhere.
  if (!secret || !gatewayFor(c.env)) return c.json({ error: 'Unavailable' }, 503)
  const [subscription] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.clientId, found.client.id))
  if (!subscription) return c.json({ error: 'Not found' }, 404)

  // A try that was started and walked away from would otherwise keep the owed payment pending.
  await releaseAbandoned(db, found.client.id)
  const token = await makeLink(db, secret, {
    clientId: found.client.id,
    email: found.user.email,
    returnTo: body.data.returnTo,
  })
  return c.json({ base: c.env.PAY_BASE_URL ?? null, path: `/card?t=${token}` })
})
