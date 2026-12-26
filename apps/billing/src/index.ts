import { WorkerEntrypoint } from 'cloudflare:workers'

import { app } from './app'
import type { Env } from './env'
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

/** The public entry: the card page, and nothing of Áskrift's. */
export default { fetch: payApp.fetch } satisfies ExportedHandler<Env>
