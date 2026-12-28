/*
 * What billing answers for Vefstjórn's subscription screen: the contract between the billing
 * Worker and the screen. Types only. Amounts are integers in minor units (øre), dates are
 * "YYYY-MM-DD" and timestamps ISO 8601. Billing works everything out; the screen only shows it.
 */

/** Months paid at a time. */
export type PlanMonths = 1 | 6 | 12

/** The first that applies wins, in the order of the status tag. */
export type SubscriptionState =
  'locked' | 'ended' | 'cancelled' | 'failed' | 'noCard' | 'paused' | 'active'

/** One line of an amount; discounts and credits are negative. */
export type AmountLine =
  | { kind: 'plan'; months: PlanMonths; from: string; amount: number }
  | { kind: 'discount'; id: number; label: string; amount: number }
  | { kind: 'credit'; id: number; label: string; amount: number }

export interface PlanOption {
  months: PlanMonths
  discountPercent: number
  /** What is charged each time. */
  total: number
  perMonth: number
  /** Against paying the same months one at a time. */
  saved: number
}

/** The payment the screen is about: the next one, the one that failed, or what reopens. */
export interface Payment {
  /** The charge date; for a failed or locked subscription, the day it first failed. */
  date: string
  lines: AmountLine[]
  total: number
}

export interface DunningSteps {
  tries: { date: string; state: 'failed' | 'next' | 'planned' }[]
  warningOn: string
  lockOn: string
}

export interface SubscriptionCard {
  id: number
  brand: string
  last4: string
  expMonth: number
  expYear: number
  primary: boolean
}

export interface SubscriptionDiscount {
  id: number
  label: string
  kind: 'percent' | 'amount'
  /** Percent, or øre. */
  value: number
  /** null: no end. */
  paymentsTotal: number | null
  paymentsUsed: number
}

export interface SubscriptionCredit {
  id: number
  label: string
  /** What is left; for a used-up credit, what it was. */
  amount: number
  used: boolean
}

export interface HistoryRow {
  /** null for a payment that failed: it has no invoice. */
  number: string | null
  date: string
  periodStart: string
  periodEnd: string
  amount: number
  /** The payment provider's order id. */
  reference: string | null
  status: 'paid' | 'failed' | 'credit'
  /** ISK per DKK when it was charged, if known. */
  iskRate: number | null
}

export interface SubscriptionView {
  state: SubscriptionState
  currency: 'DKK'
  /** ISK per DKK for approximate amounts not tied to an invoice; null when unknown. */
  iskRate: number | null
  /** The day `iskRate` is from, "YYYY-MM-DD"; null with it. */
  iskRateDate: string | null
  billingEmail: string
  /** Who is billed, as printed on the card picture. */
  holder: string
  planMonths: PlanMonths
  /** A change of plan, taking effect at the next payment. */
  pendingPlanMonths: PlanMonths | null
  nextChargeOn: string | null
  plans: PlanOption[]
  /** null when nothing is scheduled or owed. */
  payment: Payment | null
  failedTries: number
  dunning: DunningSteps | null
  lockedOn: string | null
  cancelOn: string | null
  contentKeptUntil: string | null
  cards: SubscriptionCard[]
  consent: { at: string; termsVersion: string } | null
  discounts: SubscriptionDiscount[]
  credits: SubscriptionCredit[]
  history: HistoryRow[]
}

export type UserRole = 'admin' | 'editor'

/** Billing's answer when it is told a user opened Vefstjórn. */
export interface SeenAnswer {
  role: UserRole | null
  /** Only the first time someone who was invited gets in. */
  welcome?: Welcome
}

/** The first visit of someone who was invited. */
export interface Welcome {
  name: string | null
  /** An administrator of a client with no card registered yet. */
  needsCard: boolean
}

/** What Vefstjórn learns about the signed-in user as it opens. */
export interface SessionAnswer {
  subscription: boolean
  welcome?: Welcome
}

/** What has become of the link in an invite email. */
export type InviteState = 'valid' | 'expired' | 'withdrawn' | 'accepted' | 'invalid'

/** What the page behind that link shows. */
export type InviteView =
  | { state: 'valid'; email: string; role: UserRole; expiresAt: string }
  | { state: Exclude<InviteState, 'valid'> }

/** What asking for a new link came to; `email` is masked. */
export type InviteRenewal =
  { state: 'sent'; email: string } | { state: InviteState | 'too_soon' | 'failed' }
