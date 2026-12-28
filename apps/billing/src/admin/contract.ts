/*
 * What billing answers for the super admin (admin.norduo.com): the contract between the billing
 * Worker's `Admin` entrypoint and the app. Amounts are integers in øre, dates are "YYYY-MM-DD"
 * and timestamps ISO 8601.
 */
import type {
  DunningSteps,
  Payment,
  PlanMonths,
  PlanOption,
  SubscriptionCard,
  SubscriptionCredit,
  SubscriptionDiscount,
  UserRole,
} from '@norduo/cms/subscription'

// The app takes these from here, so it needs no dependency on the CMS.
export type { AmountLine, DunningSteps, PlanMonths } from '@norduo/cms/subscription'

/**
 * A client's one status: the first that applies wins, and the list filter offers them in this
 * order. Nothing records yet that a site was opened without payment, so no client is `unpaid`.
 */
export const CLIENT_STATUSES = [
  'locked',
  'ended',
  'unpaid',
  'cancelled',
  'failed',
  'processing',
  'noCard',
  'paused',
  'active',
] as const
export type ClientStatus = (typeof CLIENT_STATUSES)[number]

/** Something to act on. A client can have several. */
export type AttentionItem = { clientId: number; name: string } & (
  | { kind: 'locked'; lockedOn: string; failedSince: string | null; byHand: boolean }
  | { kind: 'failed'; tries: number; nextTryOn: string | null; lockOn: string }
  /** `invited`: someone has an invite and nobody has signed in yet. */
  | { kind: 'noCard'; invited: boolean }
  | {
      kind: 'expiring'
      brand: string
      last4: string
      expMonth: number
      expYear: number
      expired: boolean
    }
)

export interface ClientRow {
  id: number
  name: string
  /** The site's id in its CMS config. */
  site: string
  kennitala: string | null
  planMonths: PlanMonths
  /** The price per month after the frequency discount; null when nothing is charged. */
  perMonthOre: number | null
  status: ClientStatus
  failedTries: number
}

export interface Overview {
  /** Active and cancelled-but-running subscriptions, per month. */
  mrrOre: number
  activeClients: number
  year: number
  /** Invoiced this year. */
  subscriptionIncomeOre: number
  /** Subscription income and the bills sent outside the system. */
  turnoverOre: number
  yearlyLimitOre: number
  attention: AttentionItem[]
  clients: ClientRow[]
}

export interface ClientUser {
  id: number
  name: string | null
  email: string
  role: UserRole
  status: 'invited' | 'active'
  invitedAt: string | null
  lastSeenAt: string | null
}

export interface ClientInvoice {
  number: string
  date: string
  periodStart: string
  periodEnd: string
  /** Negative for a credit note. */
  amount: number
  reference: string | null
  /** The invoice a credit note reverses. */
  reverses: string | null
}

export interface Consent {
  id: number
  at: string
  termsVersion: string
  userEmail: string
  brand: string
  last4: string
}

export interface LogEntry {
  id: number
  at: string
  actor: string
  action: string
  detail: Record<string, unknown> | null
}

export interface LogPage {
  /** Newest first. */
  entries: LogEntry[]
  total: number
}

export interface ClientPage {
  row: ClientRow
  monthlyPriceOre: number
  pendingPrice: { priceOre: number; from: string } | null
  pendingPlanMonths: PlanMonths | null
  /** What each payment frequency costs. */
  plans: PlanOption[]
  /** The next payment, the one that failed, or what reopens; null when none is scheduled. */
  payment: Payment | null
  /** null unless a payment is still owed. */
  dunning: DunningSteps | null
  failedSince: string | null
  lockedOn: string | null
  /** Closed by Norduo rather than by the lock that follows a month of failed payments. */
  lockedByHand: boolean
  pausedOn: string | null
  endedOn: string | null
  contentKeptUntil: string | null
  cancel: {
    requestedAt: string | null
    on: string
    reason: string | null
    note: string | null
  } | null
  pendingCharge: { amountOre: number; createdAt: string } | null
  cards: SubscriptionCard[]
  consents: Consent[]
  /** Those with payments left. */
  discounts: SubscriptionDiscount[]
  /** Those not used up. */
  credits: SubscriptionCredit[]
  attention: AttentionItem[]
  users: ClientUser[]
  invoices: ClientInvoice[]
  log: LogPage
}
