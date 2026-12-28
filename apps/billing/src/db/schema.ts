import type { AmountLine } from '@norduo/cms/subscription'
import { sql } from 'drizzle-orm'
import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

/*
 * Billing's own D1. Money is an integer in øre (column names end `_ore`), a date is
 * "YYYY-MM-DD" and a timestamp is ISO 8601. `invoices`, `consents` and `audit_log` are
 * append-only: they are written through `append.ts` alone.
 */

const id = () => integer('id').primaryKey({ autoIncrement: true })
const createdAt = () => text('created_at').notNull()
const clientId = () =>
  integer('client_id')
    .notNull()
    .references(() => clients.id)

export const clients = sqliteTable('clients', {
  id: id(),
  /** The site's `site.id` in its CMS config. */
  siteId: text('site_id').notNull().unique(),
  name: text('name').notNull(),
  kennitala: text('kennitala'),
  /** The one billing contact: receipts and reminders go here. */
  billingEmail: text('billing_email').notNull(),
  createdAt: createdAt(),
  // What an invoice prints beside the name. A missing one never blocks a charge.
  contactName: text('contact_name'),
  address: text('address'),
  country: text('country'),
  vskNumber: text('vsk_number'),
  /** The site's public address, e.g. "example.is". */
  domain: text('domain'),
  /** The payment provider's customer, who the saved cards belong to. */
  providerCustomerId: text('provider_customer_id'),
})

export const subscriptions = sqliteTable('subscriptions', {
  id: id(),
  clientId: clientId().unique(),
  monthlyPriceOre: integer('monthly_price_ore').notNull(),
  planMonths: integer('plan_months').notNull().default(1),
  /** A change of plan, taking effect at the next payment. */
  pendingPlanMonths: integer('pending_plan_months'),
  /** A new price and the date it takes effect. */
  pendingPriceOre: integer('pending_price_ore'),
  pendingPriceFrom: text('pending_price_from'),
  nextChargeOn: text('next_charge_on'),
  pausedOn: text('paused_on'),
  /** The first failure of the payment still owed. */
  failedSince: text('failed_since'),
  failedTries: integer('failed_tries').notNull().default(0),
  lockedOn: text('locked_on'),
  cancelRequestedAt: text('cancel_requested_at'),
  cancelOn: text('cancel_on'),
  cancelReason: text('cancel_reason'),
  cancelNote: text('cancel_note'),
  endedOn: text('ended_on'),
  createdAt: createdAt(),
  /**
   * The day of the month payments fall on, so that a short month doesn't move them for good:
   * 31 January is followed by 28 February and then 31 March.
   */
  anchorDay: integer('anchor_day'),
})

/** Only what the provider lets us keep: never a card number. */
export const paymentMethods = sqliteTable(
  'payment_methods',
  {
    id: id(),
    clientId: clientId(),
    providerId: text('provider_id').notNull(),
    brand: text('brand').notNull(),
    last4: text('last4').notNull(),
    expMonth: integer('exp_month').notNull(),
    expYear: integer('exp_year').notNull(),
    isPrimary: integer('is_primary', { mode: 'boolean' }).notNull().default(false),
    createdAt: createdAt(),
    removedAt: text('removed_at'),
  },
  (t) => [
    index('payment_methods_client').on(t.clientId),
    // The same provider card is never saved twice for a client: a repeated save fails here.
    uniqueIndex('payment_methods_provider').on(t.clientId, t.providerId),
  ],
)

/**
 * A link to the card page, made for one user in Áskrift. Its `id` is in the signed token, so a
 * link that isn't a row here is refused. It is used up by the save that stores a card, not by
 * a declined try.
 */
export const cardLinks = sqliteTable(
  'card_links',
  {
    id: text('id').primaryKey(),
    clientId: clientId(),
    userEmail: text('user_email').notNull(),
    createdAt: createdAt(),
    expiresAt: text('expires_at').notNull(),
    usedAt: text('used_at'),
  },
  (t) => [index('card_links_client').on(t.clientId)],
)

/** Append-only. */
export const consents = sqliteTable(
  'consents',
  {
    id: id(),
    clientId: clientId(),
    paymentMethodId: integer('payment_method_id')
      .notNull()
      .references(() => paymentMethods.id),
    termsVersion: text('terms_version').notNull(),
    textHash: text('text_hash').notNull(),
    userEmail: text('user_email').notNull(),
    ip: text('ip'),
    createdAt: createdAt(),
  },
  (t) => [index('consents_client').on(t.clientId)],
)

export const discounts = sqliteTable(
  'discounts',
  {
    id: id(),
    clientId: clientId(),
    kind: text('kind', { enum: ['percent', 'amount'] }).notNull(),
    /** Percent, or øre. */
    value: integer('value').notNull(),
    /** The invoice text. */
    label: text('label').notNull(),
    /** null: no end. */
    paymentsTotal: integer('payments_total'),
    paymentsUsed: integer('payments_used').notNull().default(0),
    createdAt: createdAt(),
    removedAt: text('removed_at'),
  },
  (t) => [index('discounts_client').on(t.clientId)],
)

export const credits = sqliteTable(
  'credits',
  {
    id: id(),
    clientId: clientId(),
    amountOre: integer('amount_ore').notNull(),
    /** Grows as payments use it; a credit larger than a payment carries over. */
    usedOre: integer('used_ore').notNull().default(0),
    reason: text('reason').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('credits_client').on(t.clientId)],
)

/** One payment asked of the provider: which saved card, on which of its orders. */
export interface ChargeAttempt {
  card: number
  order: string
  /** The provider would not take it, so the order shows nothing of it. */
  rejected?: true
}

/** One new round of payments on a failed charge. */
export interface Retry {
  /** Which of the automatic tries this is; null when the client asked for it, which counts as none. */
  try: 2 | 3 | null
  /** When it started. */
  at: string
}

export const charges = sqliteTable(
  'charges',
  {
    /** Our charge id: the provider order's `reference`. */
    id: text('id').primaryKey(),
    clientId: clientId(),
    periodStart: text('period_start').notNull(),
    periodEnd: text('period_end').notNull(),
    planMonths: integer('plan_months').notNull(),
    amountOre: integer('amount_ore').notNull(),
    lines: text('lines', { mode: 'json' }).$type<AmountLine[]>().notNull(),
    status: text('status', { enum: ['pending', 'succeeded', 'failed'] }).notNull(),
    providerOrderId: text('provider_order_id'),
    /**
     * Set while a try on the card page holds this charge (pending), so a try that was walked away
     * from can be told from a payment the provider has not answered: that one clears it.
     */
    tryStartedAt: text('try_started_at'),
    /** The id of the try that holds this charge: only that try can give the hold back. */
    tryId: text('try_id'),
    paymentMethodId: integer('payment_method_id').references(() => paymentMethods.id),
    /**
     * ISK per DKK on the day of `createdAt`, so the invoice never changes and Áskrift can date
     * the rate. null: none was to be had.
     */
    iskRate: real('isk_rate'),
    createdAt: createdAt(),
    paidAt: text('paid_at'),
    /**
     * The daily job's charges only: every payment it has asked the provider for, written before
     * it asks. Null on a charge the job doesn't collect.
     */
    attempts: text('attempts', { mode: 'json' }).$type<ChargeAttempt[]>(),
    /** While a run of the daily job is collecting this charge, the time its claim lapses. */
    claimedUntil: text('claimed_until'),
    /**
     * Set while a failed charge is being tried again, and cleared when that try has its answer.
     * A pending charge without it, on a failing subscription, is the card page's.
     */
    retry: text('retry', { mode: 'json' }).$type<Retry>(),
  },
  (t) => [index('charges_client').on(t.clientId, t.periodStart)],
)

/** Append-only. A credit note is a row here too, taking the next number. */
export const invoices = sqliteTable(
  'invoices',
  {
    id: id(),
    number: integer('number').notNull(),
    clientId: clientId(),
    chargeId: text('charge_id').references(() => charges.id),
    kind: text('kind', { enum: ['invoice', 'credit_note'] }).notNull(),
    /** The invoice a credit note reverses. */
    reversesNumber: integer('reverses_number'),
    issuedOn: text('issued_on').notNull(),
    periodStart: text('period_start').notNull(),
    periodEnd: text('period_end').notNull(),
    amountOre: integer('amount_ore').notNull(),
    lines: text('lines', { mode: 'json' }).$type<AmountLine[]>().notNull(),
    providerOrderId: text('provider_order_id'),
    iskRate: real('isk_rate'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('invoices_number').on(t.number),
    index('invoices_client').on(t.clientId),
    // One invoice per charge. A credit note names the same charge, so it is left out.
    uniqueIndex('invoices_charge')
      .on(t.chargeId)
      .where(sql`kind = 'invoice'`),
  ],
)

/** One row (id 1): the last number issued, in one series for every client and year. */
export const invoiceCounter = sqliteTable('invoice_counter', {
  id: integer('id').primaryKey(),
  lastNumber: integer('last_number').notNull(),
})

export const clientUsers = sqliteTable(
  'client_users',
  {
    id: id(),
    clientId: clientId(),
    /** Lowercase: the address Cloudflare Access signs in. */
    email: text('email').notNull(),
    name: text('name'),
    role: text('role', { enum: ['admin', 'editor'] }).notNull(),
    status: text('status', { enum: ['invited', 'active'] }).notNull(),
    invitedAt: text('invited_at'),
    inviteExpiresAt: text('invite_expires_at'),
    lastSeenAt: text('last_seen_at'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('client_users_email').on(t.clientId, t.email)],
)

/** Bills sent outside the system, counted against the yearly limit. */
export const otherIncome = sqliteTable('other_income', {
  id: id(),
  issuedOn: text('issued_on').notNull(),
  customer: text('customer').notNull(),
  description: text('description').notNull(),
  amountOre: integer('amount_ore').notNull(),
  createdAt: createdAt(),
})

/** A row is written before the email is sent; `key` makes a rerun send nothing twice. */
export const emailsSent = sqliteTable('emails_sent', {
  id: id(),
  clientId: clientId(),
  key: text('key').notNull().unique(),
  kind: text('kind').notNull(),
  recipient: text('recipient').notNull(),
  createdAt: createdAt(),
  sentAt: text('sent_at'),
  error: text('error'),
})

/** Append-only. */
export const auditLog = sqliteTable(
  'audit_log',
  {
    id: id(),
    clientId: integer('client_id').references(() => clients.id),
    actor: text('actor').notNull(),
    action: text('action').notNull(),
    detail: text('detail', { mode: 'json' }).$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [index('audit_log_client').on(t.clientId)],
)
