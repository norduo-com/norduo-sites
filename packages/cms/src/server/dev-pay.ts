import { Hono } from 'hono'

import type { CmsBindings } from './bindings'
import { runMode } from './run-mode'
import { DEV_PAY_PATH } from './subscription'

/**
 * Local dev and e2e only: billing's card page, which has no address of its own until
 * pay.norduo.com exists (#226), served by the site under `/__dev/pay` through the `BILLING_PAY`
 * binding. The route is there in every build and answers only in development mode, so a deployed
 * Worker (no binding, and production mode) says "Not found".
 */
export function createDevPayRoute() {
  const route = new Hono<{ Bindings: CmsBindings }>()

  route.all('/*', (c) => {
    const pay = c.env.BILLING_PAY
    if (!pay || runMode(c.env, c.req.url) !== 'development') return c.text('Not found', 404)
    const url = new URL(c.req.url)
    const path = url.pathname.slice(DEV_PAY_PATH.length) || '/'
    // The host is never resolved: a service binding goes straight to the billing Worker.
    return pay.fetch(new Request(`https://pay${path}${url.search}`, c.req.raw))
  })

  return route
}
