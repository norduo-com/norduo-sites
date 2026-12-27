import type { AmountLine } from '@norduo/cms/subscription'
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

export const clients = sqliteTable(
  'clients',
  {
    id: id(),
    /** The site's `site.id` in its CMS config. */
    siteId: text('site_id').notNull().unique(),
    name: text('name').notNull(),
    kennitala: text('kennitala'),
    /** The one billing contact: receipts and reminders go here. */
    billingEmail: text('billing_email').notNull(),
    createdAt: createdAt(),
    /* What an invite needs to know about the site. Without the address and both Access ids,
       no user can be invited or removed. */
    /** The site's public address, "https://…", where the invite link points. */
    siteUrl: text('site_url'),
    siteName: text('site_name'),
    /** The invite email's band: a "#rrggbb" colour and a logo to put on it. */
    brandColor: text('brand_color'),
    logoUrl: text('logo_url'),
    /** The Cloudflare Access application guarding the site's Vefstjórn. */
    accessAppId: text('access_app_id'),
    /** The reusable Access policy on it that lists this client's users. Billing owns it. */
    accessPolicyId: text('access_policy_id'),
    /** One request at a time writes that policy: the policy is replaced whole. */
    accessLockedUntil: text('access_locked_until'),
  },
  (t) => [
    // A policy shared by two clients would let one's users into the other's site.
    uniqueIndex('clients_access_app').on(t.accessAppId),
    uniqueIndex('clients_access_policy').on(t.accessPolicyId),
  ],
)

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
  (t) => [index('payment_methods_client').on(t.clientId)],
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
    paymentMethodId: integer('payment_method_id').references(() => paymentMethods.id),
    /**
     * ISK per DKK on the day of `createdAt`, so the invoice never changes and Áskrift can date
     * the rate. null: none was to be had.
     */
    iskRate: real('isk_rate'),
    createdAt: createdAt(),
    paidAt: text('paid_at'),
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
  (t) => [uniqueIndex('invoices_number').on(t.number), index('invoices_client').on(t.clientId)],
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
    /**
     * Where Cloudflare Access stands: `opening` until Access has taken the address in,
     * `closing` from the decision to remove it until Access has let it go. Either one that
     * stays is a call that failed.
     */
    accessState: text('access_state', { enum: ['opening', 'open', 'closing'] })
      .notNull()
      .default('open'),
  },
  (t) => [uniqueIndex('client_users_email').on(t.clientId, t.email)],
)

/**
 * One row per invite link ever made. It outlives the user it invited, so an old link can say
 * what happened to it.
 */
export const invites = sqliteTable(
  'invites',
  {
    id: id(),
    clientId: clientId(),
    email: text('email').notNull(),
    name: text('name'),
    role: text('role', { enum: ['admin', 'editor'] }).notNull(),
    /** SHA-256 of the token in the link; the token itself is only ever in the email. */
    tokenHash: text('token_hash').notNull().unique(),
    createdAt: createdAt(),
    expiresAt: text('expires_at').notNull(),
    /** A newer link was made for the same address. */
    replacedAt: text('replaced_at'),
    acceptedAt: text('accepted_at'),
    withdrawnAt: text('withdrawn_at'),
  },
  (t) => [index('invites_user').on(t.clientId, t.email)],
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
