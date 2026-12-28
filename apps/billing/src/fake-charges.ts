import type { ChargeGateway, PaymentResult } from './charge-gateway'

/*
 * The fake provider's side of the daily job. It remembers its orders only as long as the Worker
 * isolate or the test holds it, and takes no money. Every card pays unless `outcomes` says
 * otherwise, or its id ends in `_refused`: how a local database asks for a refusal.
 */

interface FakeOrder {
  reference: string
  amountOre: number
  payments: { card: string; result: PaymentResult }[]
  /** Set by a test that dates an order. */
  createdAt?: string
}

export interface FakeCharges extends ChargeGateway {
  readonly orders: Map<string, FakeOrder>
  /** By the provider's card id. */
  readonly outcomes: Record<string, PaymentResult>
  /** Everything taken, one entry per payment that went through. */
  captured(): { reference: string; amountOre: number; card: string }[]
}

export function fakeCharges(outcomes: Record<string, PaymentResult> = {}): FakeCharges {
  const orders = new Map<string, FakeOrder>()
  const known = (id: string): FakeOrder => {
    // An order made before a restart of the fake: nothing was paid on it.
    const order = orders.get(id) ?? { reference: id, amountOre: 0, payments: [] }
    orders.set(id, order)
    return order
  }

  return {
    live: false,
    orders,
    outcomes,
    createOrder({ reference, amountOre }) {
      const id = `fake_order_${crypto.randomUUID()}`
      orders.set(id, { reference, amountOre, payments: [] })
      return Promise.resolve(id)
    },
    order(id) {
      const { reference, amountOre, payments, createdAt } = known(id)
      return Promise.resolve({
        ...(createdAt ? { createdAt } : {}),
        paid: payments.some((p) => p.result === 'paid'),
        inFlight: payments.some((p) => p.result === 'inFlight'),
        closed: false,
        refused: payments.filter((p) => p.result === 'refused').length,
        reference,
        amountOre,
      })
    },
    ordersFor: (reference) =>
      Promise.resolve([...orders].filter(([, o]) => o.reference === reference).map(([id]) => id)),
    pay(id, card) {
      const result = outcomes[card] ?? (card.endsWith('_refused') ? 'refused' : 'paid')
      if (result !== 'rejected') known(id).payments.push({ card, result })
      return Promise.resolve(result)
    },
    captured: () =>
      [...orders.values()].flatMap((order) =>
        order.payments
          .filter((p) => p.result === 'paid')
          .map((p) => ({ reference: order.reference, amountOre: order.amountOre, card: p.card })),
      ),
  }
}
