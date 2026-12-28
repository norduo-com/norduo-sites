/*
 * Made-up billing data for local development and tests, one set per state the subscription
 * screen can show. It replaces everything in the database, append-only tables included, so it
 * is only ever run against a local one. Every name, price and number here is invented.
 */

import { addDays, addMonths } from './dates'

export const SEED_STATES = ['active', 'noCard', 'failed1', 'failed3', 'locked', 'ended'] as const
export type SeedState = (typeof SEED_STATES)[number]

export const isSeedState = (value: string): value is SeedState =>
  (SEED_STATES as readonly string[]).includes(value)

export const SEED_ADMIN = 'admin@example.com'
export const SEED_EDITOR = 'editor@example.com'
export const SEED_BILLING_EMAIL = 'bokhald@example.com'
/** Invited and not yet seen, so their first visit is the welcome. */
export const SEED_NEW_ADMIN = 'nyr.stjornandi@example.com'
export const SEED_NEW_EDITOR = 'nyr.ritstjori@example.com'

/** An invite link in each state, at `/bod/<token>`, with the SHA-256 the database stores. */
export const SEED_INVITES = {
  valid: {
    email: 'nyr@example.com',
    token: 'a'.repeat(32),
    hash: '3ba3f5f43b92602683c19aee62a20342b084dd5971ddd33808d81a328879a547',
  },
  expired: {
    email: 'gamall@example.com',
    token: 'b'.repeat(32),
    hash: 'bdb339768bc5e4fecbe55a442056919b2b325907d49bcbf3bf8de13781996a83',
  },
  withdrawn: {
    email: 'haettur@example.com',
    token: 'c'.repeat(32),
    hash: 'cd93782b7fb95559de14f738b65988af85d41dc1565f7c7d1ed2d035665b519c',
  },
  accepted: {
    email: SEED_EDITOR,
    token: 'd'.repeat(32),
    hash: 'fbbbb6de2aa74c3c9570d2d8db1de31eadb66113c96034a7adb21243754d7683',
  },
}

const PRICE_ORE = 50_000
const ISK_RATE = 20

/** Children first, so foreign keys don't block the delete. */
const TABLES = [
  'audit_log',
  'emails_sent',
  'other_income',
  'invites',
  'client_users',
  'invoices',
  'invoice_counter',
  'charges',
  'credits',
  'discounts',
  'consents',
  'payment_methods',
  'subscriptions',
  'clients',
]

type Value = string | number | null

const literal = (value: Value) =>
  typeof value === 'string' ? `'${value.replaceAll("'", "''")}'` : String(value ?? 'null')

/** One statement per line. */
export const emptySql = () => TABLES.map((t) => `delete from ${t};`)

export function insert(table: string, row: Record<string, Value>) {
  return `insert into ${table} (${Object.keys(row).join(', ')}) values (${Object.values(row)
    .map(literal)
    .join(', ')});`
}

const monthStart = (day: string) => `${day.slice(0, 7)}-01`

/** A made-up order id, as long as a provider's real one so the screen has to fit it. */
const orderId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

/** The invited users and their links: one still good, one long run out, one taken back. */
function inviteRows(today: string) {
  const sent = {
    createdAt: `${today}T07:00:00.000Z`,
    expiresAt: `${addDays(today, 30)}T07:00:00.000Z`,
  }
  // Fixed in the past, so it has run out whatever day the database is dated around.
  const old = { createdAt: '2020-01-01T07:00:00.000Z', expiresAt: '2020-01-31T07:00:00.000Z' }
  const user = (email: string, name: string, role: string, invite: typeof sent) =>
    insert('client_users', {
      client_id: 1,
      email,
      name,
      role,
      status: 'invited',
      invite_expires_at: invite.expiresAt,
      created_at: invite.createdAt,
    })
  const link = (
    { email, hash }: { email: string; hash: string },
    invite: typeof sent,
    used: { accepted_at?: string; withdrawn_at?: string } = {},
  ) =>
    insert('invites', {
      client_id: 1,
      email,
      role: 'editor',
      token_hash: hash,
      created_at: invite.createdAt,
      expires_at: invite.expiresAt,
      ...used,
    })

  return [
    user(SEED_NEW_ADMIN, 'Nanna Prufu', 'admin', sent),
    user(SEED_NEW_EDITOR, 'Nökkvi Prufu', 'editor', sent),
    user(SEED_INVITES.valid.email, 'Nýliði Prufu', 'editor', sent),
    user(SEED_INVITES.expired.email, 'Gamall Prufu', 'editor', old),
    link(SEED_INVITES.valid, sent),
    link(SEED_INVITES.expired, old),
    link(SEED_INVITES.withdrawn, sent, { withdrawn_at: sent.createdAt }),
    link(SEED_INVITES.accepted, sent, { accepted_at: sent.createdAt }),
  ]
}

/**
 * SQL that empties the database and fills it with `state` for the site, dated around `today`
 * ("YYYY-MM-DD") so the screen always looks current.
 */
export function seedSql(state: SeedState, siteId: string, today: string): string {
  const thisMonth = monthStart(today)
  const at = (day: string) => `${day}T07:00:00.000Z`
  // The day the payment still owed first failed: far enough back for the tries made since.
  const daysAgo: Partial<Record<SeedState, number>> = { failed1: 1, failed3: 10, locked: 35 }
  const ago = daysAgo[state]
  const failedSince = ago === undefined ? null : addDays(today, -ago)
  const endedOn = state === 'ended' ? addDays(thisMonth, -1) : null
  const nextChargeOn = failedSince ?? (endedOn ? null : addMonths(thisMonth, 1))
  // The start of the last month paid for.
  const lastPaid = addMonths(failedSince ?? thisMonth, failedSince || endedOn ? -1 : 0)

  const rows = [
    insert('clients', {
      id: 1,
      site_id: siteId,
      name: 'Prufufyrirtækið ehf.',
      billing_email: SEED_BILLING_EMAIL,
      created_at: at(addMonths(thisMonth, -6)),
    }),
    insert('subscriptions', {
      client_id: 1,
      monthly_price_ore: PRICE_ORE,
      plan_months: 1,
      next_charge_on: nextChargeOn,
      failed_since: failedSince,
      failed_tries: state === 'failed1' ? 1 : failedSince ? 3 : 0,
      locked_on: state === 'locked' && failedSince ? addMonths(failedSince, 1) : null,
      ended_on: endedOn,
      created_at: at(addMonths(thisMonth, -6)),
    }),
    insert('client_users', {
      client_id: 1,
      email: SEED_ADMIN,
      name: 'Stjórnandi Prufu',
      role: 'admin',
      status: 'active',
      created_at: at(addMonths(thisMonth, -6)),
    }),
    insert('client_users', {
      client_id: 1,
      email: SEED_EDITOR,
      name: 'Ritstjóri Prufu',
      role: 'editor',
      status: 'active',
      created_at: at(addMonths(thisMonth, -6)),
    }),
    ...inviteRows(today),
  ]

  if (state !== 'noCard') {
    rows.push(
      insert('payment_methods', {
        id: 1,
        client_id: 1,
        provider_id: 'pm_prufa_1',
        brand: 'Visa',
        last4: '1111',
        exp_month: 8,
        exp_year: Number(today.slice(0, 4)) + 3,
        is_primary: 1,
        created_at: at(addMonths(thisMonth, -6)),
      }),
      insert('payment_methods', {
        id: 2,
        client_id: 1,
        provider_id: 'pm_prufa_2',
        brand: 'Mastercard',
        last4: '4444',
        exp_month: 3,
        exp_year: Number(today.slice(0, 4)) + 2,
        is_primary: 0,
        created_at: at(addMonths(thisMonth, -5)),
      }),
      insert('consents', {
        client_id: 1,
        payment_method_id: 1,
        terms_version: 'v1',
        text_hash: 'prufa',
        user_email: SEED_ADMIN,
        created_at: at(addMonths(thisMonth, -6)),
      }),
    )
  }

  // Three paid months, unless there has never been a card.
  if (state !== 'noCard') {
    for (const [i, back] of [2, 1, 0].entries()) {
      const start = addMonths(lastPaid, -back)
      const number = i + 1
      rows.push(
        insert('invoices', {
          number,
          client_id: 1,
          kind: 'invoice',
          issued_on: start,
          period_start: start,
          period_end: addMonths(start, 1),
          amount_ore: PRICE_ORE,
          lines: JSON.stringify([{ kind: 'plan', months: 1, from: start, amount: PRICE_ORE }]),
          provider_order_id: orderId(number),
          isk_rate: ISK_RATE,
          created_at: at(start),
        }),
      )
    }
    rows.push(insert('invoice_counter', { id: 1, last_number: 3 }))
  }

  if (failedSince) {
    rows.push(
      insert('charges', {
        id: 'prufa_charge_failed',
        client_id: 1,
        period_start: failedSince,
        period_end: addMonths(failedSince, 1),
        plan_months: 1,
        amount_ore: PRICE_ORE,
        lines: JSON.stringify([{ kind: 'plan', months: 1, from: failedSince, amount: PRICE_ORE }]),
        status: 'failed',
        provider_order_id: orderId(255),
        payment_method_id: 1,
        isk_rate: ISK_RATE,
        created_at: at(failedSince),
      }),
    )
  }

  // A discount and a credit while all is well, so the screen's breakdown has something to show.
  if (state === 'active') {
    rows.push(
      insert('discounts', {
        client_id: 1,
        kind: 'percent',
        value: 10,
        label: 'Prufuafsláttur',
        payments_total: 3,
        payments_used: 1,
        created_at: at(addMonths(thisMonth, -1)),
      }),
      insert('credits', {
        client_id: 1,
        amount_ore: 7_500,
        reason: 'Inneign vegna prufu',
        created_at: at(thisMonth),
      }),
    )
  }

  return [...emptySql(), ...rows, ''].join('\n')
}
