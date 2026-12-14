import { and, eq } from 'drizzle-orm'
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1'
import { Hono } from 'hono'
import { z } from 'zod'

import { clients, clientUsers, subscriptions } from './db/schema'
import { subscriptionView } from './view'

export interface Env {
  DB: D1Database
}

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
