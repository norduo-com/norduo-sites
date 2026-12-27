/*
 * The super admin's routes. Only the `Admin` entrypoint serves them (`../index.ts`), and every
 * one asks for a Cloudflare Access token of the super admin's own Access application. The check
 * is here, not in the app in front: a site's Worker holds a binding to billing too.
 */
import { verifyAccessJwt } from '@norduo/cms/access'
import { drizzle } from 'drizzle-orm/d1'
import { type Context as HonoContext, Hono } from 'hono'
import { defineMiddleware } from 'hono/handler'
import { z } from 'zod'

import type { Env } from '../app'
import { changeRole, inviteUser, type Outcome, removeUser, resendInvite } from '../users/users'
import type { InviteRequest, ResendRequest, RoleRequest, UserError } from './contract'
import { loadClient, loadLog, loadOverview } from './data'

export interface AdminEnv extends Env {
  /** e.g. "norduo.cloudflareaccess.com". */
  ACCESS_TEAM_DOMAIN?: string
  /** The AUD tag of the super admin's Access application. */
  ACCESS_AUD?: string
}

interface Context {
  Bindings: AdminEnv
  Variables: { email: string }
}

const requireAccess = defineMiddleware<Context>(async (c, next) => {
  c.header('cache-control', 'no-store')
  const { ACCESS_TEAM_DOMAIN: teamDomain, ACCESS_AUD: aud } = c.env
  // Without both, the token could not be tied to this application: refuse everyone.
  if (!teamDomain || !aud) {
    console.warn('adminAccess', 'ACCESS_TEAM_DOMAIN or ACCESS_AUD is not set')
    return c.json({ error: 'Unavailable' }, 503)
  }
  const email = await verifyAccessJwt(c.req.header('cf-access-jwt-assertion'), { teamDomain, aud })
  // A token without an address (a service token) is nobody.
  if (!email) return c.json({ error: 'Unauthorized' }, 401)
  c.set('email', email)
  await next()
})

const id = z.coerce.number().int().positive()

const today = () => new Date().toISOString().slice(0, 10)

export const adminApp = new Hono<Context>()

adminApp.use('*', requireAccess)

adminApp.get('/admin/me', (c) => c.json({ email: c.get('email') }))

adminApp.get('/admin/overview', async (c) => c.json(await loadOverview(drizzle(c.env.DB), today())))

adminApp.get('/admin/clients/:id', async (c) => {
  const client = id.safeParse(c.req.param('id'))
  const page = client.success ? await loadClient(drizzle(c.env.DB), client.data, today()) : null
  return page ? c.json(page) : c.json({ error: 'Not found' }, 404)
})

adminApp.get('/admin/clients/:id/log', async (c) => {
  const client = id.safeParse(c.req.param('id'))
  const before = id.optional().safeParse(c.req.query('before'))
  if (!client.success || !before.success) return c.json({ error: 'Bad request' }, 400)
  return c.json(await loadLog(drizzle(c.env.DB), client.data, before.data))
})

/* The client's Vefstjórn users. The log names whoever's Access token asked. */

const role = z.enum(['admin', 'editor'])
const inviteRequest = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  name: z
    .string()
    .trim()
    .max(100)
    .nullable()
    .transform((name) => (name === '' ? null : name)),
  role,
}) satisfies z.ZodType<InviteRequest>
const resendRequest = z.object({ inviteId: id.nullable() }) satisfies z.ZodType<ResendRequest>
const roleRequest = z.object({ role }) satisfies z.ZodType<RoleRequest>
const theUser = z.object({ id, user: id })

const STATUS = {
  bad_request: 400,
  not_found: 404,
  exists: 409,
  last_admin: 409,
  changed: 409,
  busy: 409,
  too_soon: 429,
  not_configured: 503,
  access_failed: 502,
  policy_not_ours: 502,
  still_allowed: 502,
  send_failed: 502,
} as const satisfies Record<UserError, number>

function answer(c: HonoContext<Context>, outcome: Outcome) {
  if (outcome.ok) return c.json(outcome)
  console.warn('clientUsers', outcome.error)
  return c.json({ error: outcome.error }, STATUS[outcome.error])
}

const badRequest: Outcome = { ok: false, error: 'bad_request' }

/** The body as `schema` has it, or undefined. */
async function bodyOf<T>(c: HonoContext<Context>, schema: z.ZodType<T>) {
  const body: unknown = await c.req.json().catch(() => undefined)
  return schema.safeParse(body).data
}

adminApp.post('/admin/clients/:id/users', async (c) => {
  const client = id.safeParse(c.req.param('id'))
  const body = await bodyOf(c, inviteRequest)
  if (!client.success || !body) return answer(c, badRequest)
  return answer(c, await inviteUser(c.env, client.data, body, c.get('email')))
})

adminApp.post('/admin/clients/:id/users/:user/resend', async (c) => {
  const at = theUser.safeParse(c.req.param())
  const body = await bodyOf(c, resendRequest)
  if (!at.success || !body) return answer(c, badRequest)
  const { id: client, user } = at.data
  return answer(c, await resendInvite(c.env, client, user, body.inviteId, c.get('email')))
})

adminApp.patch('/admin/clients/:id/users/:user', async (c) => {
  const at = theUser.safeParse(c.req.param())
  const body = await bodyOf(c, roleRequest)
  if (!at.success || !body) return answer(c, badRequest)
  const { id: client, user } = at.data
  return answer(c, await changeRole(c.env, client, user, body.role, c.get('email')))
})

adminApp.delete('/admin/clients/:id/users/:user', async (c) => {
  const at = theUser.safeParse(c.req.param())
  if (!at.success) return answer(c, badRequest)
  const { id: client, user } = at.data
  return answer(c, await removeUser(c.env, client, user, c.get('email')))
})
