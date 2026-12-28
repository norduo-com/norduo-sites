import { z } from 'zod'

import type { ChargeGateway, OrderState, PaymentResult } from './charge-gateway'

/*
 * Revolut's Merchant API, the part the daily job and the webhook use: create an order, look it
 * up (by id or by our reference), pay it with a saved card. Written from Revolut's published OpenAPI description
 * (github.com/revolut-engineering/revolut-openapi, merchant-2026-10-06) and not yet run against
 * the sandbox. The API takes no idempotency key on these calls, so the caller looks an order's
 * payments up before asking for another.
 */

export const API_VERSION = '2026-10-06'
const LIVE_URL = 'https://merchant.revolut.com'
const TIMEOUT_MS = 20_000

const PAID = ['captured', 'completed']
const REFUSED = ['declined', 'soft_declined', 'cancelled', 'failed']

const paymentSchema = z.object({ state: z.string() })
const orderSchema = z.object({
  id: z.string(),
  state: z.string(),
  type: z.string().optional(),
  created_at: z.string().optional(),
  amount: z.number().optional(),
  currency: z.string().optional(),
  merchant_order_data: z.object({ reference: z.string().optional() }).optional(),
  payments: z.array(paymentSchema).optional(),
})
const orderListSchema = z.object({
  orders: z.array(z.object({ id: z.string(), type: z.string().optional() })),
})

/** A refund or chargeback is an order too, and may carry our reference: it is not a payment. */
const isPayment = (order: { type?: string }) => order.type === undefined || order.type === 'payment'

export class RevolutError extends Error {
  constructor(
    readonly status: number,
    call: string,
  ) {
    super(`revolut ${call} answered ${String(status)}`)
  }
}

const resultOf = (state: string): PaymentResult =>
  PAID.includes(state) ? 'paid' : REFUSED.includes(state) ? 'refused' : 'inFlight'

export function revolutCharges({
  secretKey,
  apiUrl,
  fetcher = fetch,
}: {
  secretKey: string
  /** "https://merchant.revolut.com", or the sandbox's. */
  apiUrl: string
  fetcher?: typeof fetch
}): ChargeGateway {
  const call = async (method: 'GET' | 'POST', path: string, body?: unknown) =>
    fetcher(new URL(path, apiUrl).toString(), {
      method,
      headers: {
        authorization: `Bearer ${secretKey}`,
        'revolut-api-version': API_VERSION,
        accept: 'application/json',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })

  const orderPath = (id: string) => `/api/orders/${encodeURIComponent(id)}`

  return {
    live: new URL(apiUrl).origin === LIVE_URL,

    async createOrder({ reference, amountOre, customerId }) {
      const response = await call('POST', '/api/orders', {
        amount: amountOre,
        currency: 'DKK',
        ...(customerId ? { customer: { id: customerId } } : {}),
        merchant_order_data: { reference },
      })
      if (!response.ok) throw new RevolutError(response.status, 'create order')
      return z.object({ id: z.string() }).parse(await response.json()).id
    },

    async order(orderId) {
      const response = await call('GET', orderPath(orderId))
      if (!response.ok) throw new RevolutError(response.status, 'retrieve order')
      const order = orderSchema.parse(await response.json())
      const results = (order.payments ?? []).map((p) => resultOf(p.state))
      const paid = order.state === 'completed' || results.includes('paid')
      return {
        paid,
        inFlight:
          !paid &&
          (order.state === 'processing' ||
            order.state === 'authorised' ||
            results.includes('inFlight')),
        closed: order.state === 'cancelled' || order.state === 'failed',
        refused: results.filter((r) => r === 'refused').length,
        reference: isPayment(order) ? (order.merchant_order_data?.reference ?? null) : null,
        amountOre: order.currency === 'DKK' ? (order.amount ?? null) : null,
        ...(order.created_at ? { createdAt: order.created_at } : {}),
      } satisfies OrderState
    },

    async ordersFor(reference) {
      const query = new URLSearchParams({ merchant_order_data_reference: reference })
      const response = await call('GET', `/api/orders?${query.toString()}`)
      if (!response.ok) throw new RevolutError(response.status, 'list orders')
      const { orders } = orderListSchema.parse(await response.json())
      return orders.filter(isPayment).map((o) => o.id)
    },

    async pay(orderId, cardId) {
      const response = await call('POST', `${orderPath(orderId)}/payments`, {
        saved_payment_method: { type: 'card', id: cardId, initiator: 'merchant' },
      })
      // 422: the provider won't take this payment at all (a card it can't charge).
      if (response.status === 422) return 'rejected'
      if (!response.ok) throw new RevolutError(response.status, 'pay order')
      return resultOf(paymentSchema.parse(await response.json()).state)
    },
  }
}
