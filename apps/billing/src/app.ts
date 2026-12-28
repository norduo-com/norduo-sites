import type { CardRefusal } from '@norduo/cms/subscription'
import { and, eq } from 'drizzle-orm'
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1'
import { type Context, Hono } from 'hono'
import { z } from 'zod'

import { releaseAbandoned } from './card'
import { makeLink } from './card-link'
import { clients, clientUsers, subscriptions } from './db/schema'
import type { Env } from './env'
import { gatewayFor } from './gateway'
import { type CardAction, makePrimary, removeCard } from './manage-cards'
import { subscriptionView } from './view'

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

/**
 * Records that a user was in Vefstjórn just now, which also accepts their invite, and answers
 * with their role.
 */
app.post('/sites/:site/seen', async (c) => {
  const db = drizzle(c.env.DB)
  const found = await userOf(db, c.req.param('site'), c.req.header(USER_HEADER))
  if (!found) return c.json({ role: null })
  await db
    .update(clientUsers)
    .set({ lastSeenAt: new Date().toISOString(), status: 'active' })
    .where(eq(clientUsers.id, found.user.id))
  return c.json({ role: found.user.role })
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

/** A card's id in the address. */
const cardId = z
  .string()
  .regex(/^\d{1,15}$/)
  .transform(Number)

/**
 * The two things an administrator does with a saved card (`manage-cards.ts`). Both answer the
 * subscription as it then is, or why nothing changed.
 */
async function onCard(
  c: Context<{ Bindings: Env }, '/sites/:site/cards/:card'>,
  act: (db: DrizzleD1Database, action: CardAction) => Promise<'done' | CardRefusal>,
) {
  const db = drizzle(c.env.DB)
  const found = await userOf(db, c.req.param('site'), c.req.header(USER_HEADER))
  if (found?.user.role !== 'admin') return c.json({ error: 'Forbidden' }, 403)
  const id = cardId.safeParse(c.req.param('card'))
  const result = id.success
    ? await act(db, { clientId: found.client.id, cardId: id.data, actor: found.user.email })
    : 'notFound'
  if (result !== 'done') {
    console.warn('card-refused', result)
    return c.json({ error: result }, result === 'notFound' ? 404 : 409)
  }
  const [subscription] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.clientId, found.client.id))
  if (!subscription) return c.json({ error: 'Not found' }, 404)
  return c.json(await subscriptionView(db, found.client, subscription))
}

app.post('/sites/:site/cards/:card/primary', (c) => onCard(c, makePrimary))

app.delete('/sites/:site/cards/:card', (c) =>
  onCard(c, (db, action) => removeCard(db, { ...action, gateway: gatewayFor(c.env) })),
)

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
