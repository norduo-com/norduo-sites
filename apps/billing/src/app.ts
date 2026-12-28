import type { InviteView, SeenAnswer } from '@norduo/cms/subscription'
import { and, eq, isNull } from 'drizzle-orm'
import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1'
import { Hono } from 'hono'
import { z } from 'zod'

import { clients, clientUsers, invites, paymentMethods, subscriptions } from './db/schema'
import type { AccessEnv } from './users/access'
import { findInvite, renewInvite } from './users/users'
import { subscriptionView } from './view'

export interface Env extends AccessEnv {
  DB: D1Database
  /** The `send_email` binding the invite emails go out through. */
  EMAIL?: SendEmail
  /** Norduo's own addresses, comma separated: they keep their access when a client drops them. */
  NORDUO_EMAILS?: string
}

/**
 * The site's Worker says who is signed in: it has checked their Access token, and only a
 * Worker with a service binding can reach billing at all.
 */
export const USER_HEADER = 'x-user-email'

const email = z.email().max(254).toLowerCase()

/**
 * The signed-in user's row for the site's client, or undefined. An invite that expired before
 * its first sign-in makes nobody a user, and nor does a row that is being removed.
 */
async function userOf(db: DrizzleD1Database, site: string, address: string | undefined) {
  const parsed = email.safeParse(address)
  if (!parsed.success) return undefined
  const [row] = await db
    .select({ user: clientUsers, client: clients })
    .from(clientUsers)
    .innerJoin(clients, eq(clients.id, clientUsers.clientId))
    .where(and(eq(clients.siteId, site), eq(clientUsers.email, parsed.data)))
  if (row?.user.accessState === 'closing') return undefined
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
  if (!found) return c.json({ role: null } satisfies SeenAnswer)
  const { user } = found
  const at = new Date().toISOString()
  const seen = db
    .update(clientUsers)
    // Getting in proves Access has them, whatever a failed call left on the row.
    .set({ lastSeenAt: at, status: 'active', accessState: 'open' })
    .where(eq(clientUsers.id, user.id))
  if (user.status !== 'invited') {
    await seen
    return c.json({ role: user.role } satisfies SeenAnswer)
  }
  await db.batch([
    seen,
    db
      .update(invites)
      .set({ acceptedAt: at })
      .where(
        and(
          eq(invites.clientId, user.clientId),
          eq(invites.email, user.email),
          isNull(invites.acceptedAt),
        ),
      ),
  ])
  const needsCard = user.role === 'admin' && !(await hasCard(db, user.clientId))
  return c.json({ role: user.role, welcome: { name: user.name, needsCard } } satisfies SeenAnswer)
})

async function hasCard(db: DrizzleD1Database, clientId: number) {
  const cards = await db
    .select({ id: paymentMethods.id })
    .from(paymentMethods)
    .where(and(eq(paymentMethods.clientId, clientId), isNull(paymentMethods.removedAt)))
    .limit(1)
  return cards.length > 0
}

/* The page behind an invite link. It takes no user: whoever has the link was sent it. */

app.get('/sites/:site/invites/:token', async (c) => {
  c.header('cache-control', 'no-store')
  const found = await findInvite(drizzle(c.env.DB), c.req.param('site'), c.req.param('token'))
  const view: InviteView =
    found.state === 'valid'
      ? {
          state: found.state,
          email: found.invite.email,
          role: found.invite.role,
          expiresAt: found.invite.expiresAt,
        }
      : { state: found.state }
  return c.json(view)
})

app.post('/sites/:site/invites/:token/renew', async (c) =>
  c.json(await renewInvite(c.env, c.req.param('site'), c.req.param('token'))),
)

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
