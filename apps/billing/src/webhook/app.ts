import { drizzle } from 'drizzle-orm/d1'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'

import { type ChargeGateway, chargeGatewayFor } from '../charge-gateway'
import { inCopenhagen } from '../dates'
import type { Env } from '../env'
import { emptySummary } from '../job/context'
import { mayCharge } from '../job/daily'
import { lookUpOrder } from '../job/reconcile'
import { verifySignature } from './signature'

/*
 * The provider's webhook, on billing's public side. Anyone can call it, so nothing is done
 * without a signature made with our signing secret, and the event is believed only as far as
 * which order to look up. A repeat finds the order as it was and changes nothing.
 *
 * 204 means done. Any 4xx makes the provider deliver the event again, three times at ten
 * minute intervals; the daily job's look-ups catch what is still missed.
 */

/** An event is a few hundred bytes. */
const MAX_BODY = 64 * 1024

/** Payouts, disputes and the like name no order. */
const eventSchema = z.object({
  event: z.string(),
  order_id: z
    .string()
    .regex(/^[\w-]{1,100}$/)
    .optional(),
})

function parsed(body: Uint8Array): unknown {
  try {
    return JSON.parse(new TextDecoder().decode(body))
  } catch {
    // Not JSON: the schema refuses the null, and the refusal is logged there.
    return null
  }
}

export function webhookRoutes({
  gateway = chargeGatewayFor,
  now = () => new Date(),
}: { gateway?: (env: Env) => ChargeGateway | null; now?: () => Date } = {}) {
  const routes = new Hono<{ Bindings: Env }>()

  /** A refusal is logged with its reason, which is all the sender is not told. */
  const refused = (reason: string) => {
    console.warn('revolut-webhook refused', reason)
  }

  // Stops reading at the cap, so a huge body is never held in memory.
  const limit = bodyLimit({
    maxSize: MAX_BODY,
    onError: (c) => {
      refused('too-large')
      return c.text('Too large', 413)
    },
  })

  routes.post('/revolut', limit, async (c) => {
    const secret = c.env.REVOLUT_WEBHOOK_SECRET
    const provider = gateway(c.env)
    // Without the secret nothing can be told from a forgery; without the provider nothing can
    // be looked up.
    if (!secret || !provider) {
      refused('not-configured')
      return c.text('Unavailable', 503)
    }

    const body = new Uint8Array(await c.req.arrayBuffer())
    const signed = await verifySignature({
      secret,
      body,
      timestamp: c.req.header('revolut-request-timestamp'),
      signature: c.req.header('revolut-signature'),
      now: now().getTime(),
    })
    if (!signed) {
      refused('signature-or-timestamp')
      return c.text('Unauthorized', 401)
    }

    const event = eventSchema.safeParse(parsed(body))
    if (!event.success) {
      refused('not-an-event')
      return c.text('Bad request', 400)
    }
    const orderId = event.data.order_id
    if (!orderId) return c.body(null, 204)

    try {
      const job = {
        db: drizzle(c.env.DB),
        day: inCopenhagen(now()).day,
        now,
        // Counted as a run's would be; only the daily job reports them.
        summary: emptySummary(false),
        charges: provider,
      }
      const outcome = await lookUpOrder(job, orderId, mayCharge(c.env))
      return outcome === 'done' ? c.body(null, 204) : c.text('Try again', 409)
    } catch (error) {
      console.error(
        'revolut-webhook error',
        JSON.stringify({ order: orderId }),
        error instanceof Error ? error.message : String(error),
      )
      return c.text('Try again', 409)
    }
  })

  return routes
}
