import { WorkerEntrypoint } from 'cloudflare:workers'

import { adminApp, type AdminEnv } from './admin/app'
import { app, type Env } from './app'

/**
 * What a service binding with `entrypoint: "Admin"` reaches: the super admin's routes, behind
 * Cloudflare Access. The default entry below has none of them.
 */
export class Admin extends WorkerEntrypoint<AdminEnv> {
  override fetch(request: Request) {
    return adminApp.fetch(request, this.env)
  }
}

export default { fetch: app.fetch } satisfies ExportedHandler<Env>
