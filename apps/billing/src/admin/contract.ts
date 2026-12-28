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
  inviteExpiresAt: string | null
  /** An invite nobody used in time. */
  expired: boolean
  lastSeenAt: string | null
  /** `opening` or `closing` that stays: Cloudflare Access was not changed yet. */
  accessState: 'opening' | 'open' | 'closing'
  /** The newest invite link, which "send again" names; null if none was ever made. */
  inviteId: number | null
  /** false: the newest invite email did not go out. */
  inviteSent: boolean
}

/** POST /admin/clients/:id/users */
export interface InviteRequest {
  email: string
  name: string | null
  role: UserRole
}

/** POST /admin/clients/:id/users/:user/resend */
export interface ResendRequest {
  inviteId: number | null
}

/** PATCH /admin/clients/:id/users/:user */
export interface RoleRequest {
  role: UserRole
}

/**
 * Why a change to a client's users was refused or only partly made. A refusal is
 * `{ "error": "<one of these>" }`.
 */
export const USER_ERRORS = [
  'bad_request',
  'not_found',
  /** The address is on the client's list already. */
  'exists',
  'last_admin',
  /** Someone else changed the user first. */
  'changed',
  /** Another change to this client's users is under way. */
  'busy',
  /** A setting is missing: the Access token, the client's site and Access ids, or email. */
  'not_configured',
  /** Cloudflare Access failed, or didn't answer. */
  'access_failed',
  /** The Access policy holds rules that billing did not put there. */
  'policy_not_ours',
  /** Another rule on the Access application still lets the address in. */
  'still_allowed',
  /** Access was changed, but the email did not go out. */
  'send_failed',
  /** A new link was sent within the last hour. */
  'too_soon',
] as const
export type UserError = (typeof USER_ERRORS)[number]

/** What a change to a client's users answers when it went through. */
export interface UserChanged {
  ok: true
  /** The user is gone from the client, but the address is Norduo's and still gets in. */
  keeps?: 'norduo'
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
