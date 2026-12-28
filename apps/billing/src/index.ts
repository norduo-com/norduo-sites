import { WorkerEntrypoint } from 'cloudflare:workers'

import { adminApp, type AdminEnv } from './admin/app'
import { app } from './app'
import type { Env } from './env'
import { scheduledRun } from './job/daily'
import { payApp } from './pay/app'

/**
 * What a service binding with `entrypoint: "Internal"` reaches: Áskrift's private routes. The
 * site's Worker asks for it by name; nothing else can, and the default entry below has none of
 * these paths.
 */
export class Internal extends WorkerEntrypoint<Env> {
  override fetch(request: Request) {
    return app.fetch(request, this.env)
  }
}

/**
 * What a service binding with `entrypoint: "Admin"` reaches: the super admin's routes, behind
 * Cloudflare Access. The default entry below has none of them.
 */
export class Admin extends WorkerEntrypoint<AdminEnv> {
  override fetch(request: Request) {
    return adminApp.fetch(request, this.env)
  }
}

/**
 * The public entry: the card page, and nothing of Áskrift's or the super admin's. The Cron
 * Trigger lands here too.
 */
export default {
  fetch: payApp.fetch,
  async scheduled(controller, env) {
    await scheduledRun(env, new Date(controller.scheduledTime))
  },
} satisfies ExportedHandler<Env>
