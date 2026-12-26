/*
 * The super admin's routes. Only the `Admin` entrypoint serves them (`../index.ts`), and every
 * one asks for a Cloudflare Access token of the super admin's own Access application. The check
 * is here, not in the app in front: a site's Worker holds a binding to billing too.
 */
import { verifyAccessJwt } from '@norduo/cms/access'
import { drizzle } from 'drizzle-orm/d1'
import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'

import type { Env } from '../app'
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

const requireAccess = createMiddleware<Context>(async (c, next) => {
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
