import type { Env } from './env'
import { fakeCharges } from './fake-charges'
import { revolutCharges } from './revolut'

/*
 * Charging a saved card without the client there (a merchant-initiated payment), which is what
 * the daily job does. `gateway.ts` is the card page's side of the provider; `revolut.ts` is the
 * real one of this side, and `fake-charges.ts` stands in for local development and tests.
 */

/** An order as the provider has it now, whatever we were last told about it. */
export interface OrderState {
  /** The money is taken. */
  paid: boolean
  /** A payment on it is still being decided: no other may be asked for. */
  inFlight: boolean
  /** The order takes no more payments. */
  closed: boolean
  /** How many payments on it were refused. */
  refused: number
  /** Our charge id, as the order was made with it; null for a refund or an order with none. */
  reference: string | null
  /** The order's total in øre; null when it isn't in DKK. */
  amountOre: number | null
  /** When the order was made, if the provider says. */
  createdAt?: string
}

/**
 * What became of one payment just asked for. A `refused` one is on the order, and counted in its
 * `refused`; a `rejected` one was not taken at all and leaves nothing there.
 */
export type PaymentResult = 'paid' | 'inFlight' | 'refused' | 'rejected'

export interface ChargeGateway {
  /** False for the fake and for Revolut's sandbox: nothing they take is real. */
  readonly live: boolean
  /** An order takes no money until a payment is asked for on it. */
  createOrder(input: {
    /** Our charge id. */
    reference: string
    amountOre: number
    /** The provider's customer the saved cards belong to, if we know it. */
    customerId: string | null
  }): Promise<string>
  order(orderId: string): Promise<OrderState>
  /** The ids of the payment orders made with this reference, our charge id. */
  ordersFor(reference: string): Promise<string[]>
  /**
   * Asks the saved card for the order's amount. It throws when the answer is unknown (no reply,
   * a server error): the payment may or may not be on its way.
   */
  pay(orderId: string, cardId: string): Promise<PaymentResult>
}

/**
 * The provider the daily job charges, or null when none is configured. The fake is asked for by
 * name in `DAILY_CHARGE`: `GATEWAY` alone never gives it, so a live run can't mark charges paid
 * without money because the card page was set up with the fake.
 */
export function chargeGatewayFor(env: Env): ChargeGateway | null {
  if (env.DAILY_CHARGE === 'fake') return fakeCharges()
  if (env.GATEWAY === 'revolut' && env.REVOLUT_SECRET_KEY && env.REVOLUT_API_URL) {
    return revolutCharges({ secretKey: env.REVOLUT_SECRET_KEY, apiUrl: env.REVOLUT_API_URL })
  }
  return null
}
