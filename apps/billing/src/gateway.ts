import type { Env } from './env'
import { fakeGateway } from './fake-gateway'

/*
 * The card page talks to the payment provider only through this interface, so that Revolut
 * (and what it can and can't do) stays on one side of it. `fake-gateway.ts` stands in until the
 * Revolut sandbox is connected (#226).
 */

export interface SavedCard {
  /** The provider's id for the stored card: what a later charge is made with. */
  providerId: string
  brand: string
  last4: string
  expMonth: number
  expYear: number
}

export type DeclineReason = 'declined' | 'insufficientFunds' | 'expired'

/** What happened to one try, as the provider reports it. */
export type CardOutcome =
  /** The card is stored and, if money was asked, it was paid. */
  | { status: 'saved'; card: SavedCard; orderId: string }
  /** The provider kept the card although the payment was refused. */
  | { status: 'savedUnpaid'; card: SavedCard; orderId: string; reason: DeclineReason }
  /** Refused: nothing is stored and nothing was taken. */
  | { status: 'declined'; reason: DeclineReason }
  /** The bank's confirmation (3-D Secure) was not completed. */
  | { status: 'cancelled' }
  /** No answer yet: the payment may still go through, so its order is kept to be looked up. */
  | { status: 'pending'; orderId: string }

export interface BeginInput {
  /** Our charge id when money is taken, so the provider's order carries it as its reference. */
  reference: string
  /** Øre to take now. 0 stores the card with a check that takes nothing. */
  amountOre: number
  customer: { name: string; email: string }
}

/** What the provider says about a try, with the order it belongs to. */
export interface ProviderReport {
  /** The `reference` the try was opened with. */
  reference: string
  /** Øre the try was opened for. */
  amountOre: number
  result: CardOutcome
}

export interface CardGateway {
  /** "fake" shows a marker on the page: nothing it does is real. */
  readonly kind: 'fake' | 'live'
  /**
   * How a card is checked when no money is taken: a 0 DKK check, or else the smallest hold,
   * cancelled at once. The page says which. Whether Revolut allows the first is #200.
   */
  readonly check: 'zero' | 'hold'
  /**
   * The browser script that draws the card field (see `pay/client.ts` for what it must do),
   * relative to the card page or absolute.
   */
  readonly widgetPath: string
  /** Other origins the page may load scripts, frames and connections from. None for the fake. */
  readonly origins: readonly string[]
  /** Opens one try. `session` is handed to the browser script, which confirms it. */
  begin(input: BeginInput): Promise<{ session: string }>
  /**
   * What happened, asked of the provider; null if `handle` is not one it knows. `handle` comes
   * from the browser script, but the answer must not depend on trusting it (the real one looks
   * the order up).
   */
  outcome(handle: string): Promise<ProviderReport | null>
  /**
   * Deletes a stored card at the provider. Billing has dropped the card by then and never
   * charges it, so a rejection only leaves a card behind at the provider; give up within a few
   * seconds, as the client is waiting. Revolut files saved cards under a customer
   * (`DELETE /api/customers/{customer_id}/payment-methods/{payment_method_id}`), so it needs
   * `customerId`, which billing doesn't record yet: it passes null.
   */
  forget(card: { providerId: string; customerId: string | null }): Promise<void>
}

/** The provider named by `GATEWAY`, or null when none is configured. */
export function gatewayFor(env: Env): CardGateway | null {
  if (!env.LINK_SECRET) return null
  if (env.GATEWAY === 'fake') return fakeGateway(env.LINK_SECRET, 'zero')
  if (env.GATEWAY === 'fake-hold') return fakeGateway(env.LINK_SECRET, 'hold')
  return null
}
