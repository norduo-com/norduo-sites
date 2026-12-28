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

const PRICE_ORE = 50_000
const ISK_RATE = 20

/** Children first, so foreign keys don't block the delete. */
const TABLES = [
  'card_links',
  'audit_log',
  'emails_sent',
  'other_income',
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

function insert(table: string, row: Record<string, Value>) {
  return `insert into ${table} (${Object.keys(row).join(', ')}) values (${Object.values(row)
    .map(literal)
    .join(', ')});`
}

const monthStart = (day: string) => `${day.slice(0, 7)}-01`

/** A made-up order id, as long as a provider's real one so the screen has to fit it. */
const orderId = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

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
      const charge = `prufa_charge_${String(number)}`
      const paid = {
        client_id: 1,
        period_start: start,
        period_end: addMonths(start, 1),
        amount_ore: PRICE_ORE,
        lines: JSON.stringify([{ kind: 'plan', months: 1, from: start, amount: PRICE_ORE }]),
        provider_order_id: orderId(number),
        isk_rate: ISK_RATE,
        created_at: at(start),
      }
      rows.push(
        // The charge behind the invoice: its PDF is built from both when first downloaded.
        insert('charges', {
          ...paid,
          id: charge,
          plan_months: 1,
          status: 'succeeded',
          payment_method_id: 1,
          paid_at: at(start),
        }),
        insert('invoices', {
          ...paid,
          number,
          charge_id: charge,
          kind: 'invoice',
          issued_on: start,
        }),
        // Sent already, so a local run of the daily job sends nothing for it.
        insert('emails_sent', {
          client_id: 1,
          key: `receipt:${start.slice(0, 4)}-${String(number).padStart(4, '0')}`,
          kind: 'receipt',
          recipient: SEED_BILLING_EMAIL,
          created_at: at(start),
          sent_at: at(start),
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

  return [...TABLES.map((t) => `delete from ${t};`), ...rows, ''].join('\n')
}
