/*
 * Made-up clients for the super admin in local development and tests, at least one in every
 * state it can show. It replaces everything in the database, so it is only ever run against a
 * local one. Every name, price and number here is invented.
 */
import { addDays, addMonths } from '../dates'
import { emptySql, insert } from '../seed'

/** `clients`: one per state. `many`: enough to fill a second page. `empty`: none. */
export const ADMIN_SEEDS = ['clients', 'many', 'empty'] as const
export type AdminSeed = (typeof ADMIN_SEEDS)[number]

export const isAdminSeed = (value: string): value is AdminSeed =>
  (ADMIN_SEEDS as readonly string[]).includes(value)

const PRICE_ORE = 40_000
const ISK_RATE = 20

interface Card {
  brand: string
  last4: string
  expMonth: number
  expYear: number
}

interface Spec {
  name: string
  site: string
  /** Columns of `subscriptions` that differ from a paid-up monthly one. */
  sub?: Record<string, string | number | null>
  cards?: Card[]
  /** An invite nobody has used, instead of an administrator who has signed in. */
  invited?: boolean
  /** Paid months, each with an invoice. */
  paid?: number
}

export function seedAdminSql(variant: AdminSeed, today: string): string {
  const thisMonth = `${today.slice(0, 7)}-01`
  const nextMonth = addMonths(thisMonth, 1)
  const at = (day: string) => `${day}T07:00:00.000Z`
  const year = Number(today.slice(0, 4))
  const since = addMonths(thisMonth, -8)

  const visa: Card = { brand: 'Visa', last4: '1111', expMonth: 8, expYear: year + 3 }
  const master: Card = { brand: 'Mastercard', last4: '4444', expMonth: 3, expYear: year + 2 }
  const owing = (daysAgo: number, tries: number) => ({
    failed_since: addDays(today, -daysAgo),
    failed_tries: tries,
    next_charge_on: addDays(today, -daysAgo),
  })

  const specs: Spec[] = [
    {
      name: 'Tómatur ehf.',
      site: 'tomatur',
      sub: { pending_plan_months: 12 },
      cards: [visa, master],
    },
    { name: 'Rófa slf.', site: 'rofa', sub: owing(1, 1) },
    { name: 'Kál ehf.', site: 'kal', sub: owing(10, 3) },
    {
      name: 'Gulrót ehf.',
      site: 'gulrot',
      sub: { ...owing(35, 3), locked_on: addMonths(addDays(today, -35), 1) },
    },
    { name: 'Næpa hf.', site: 'naepa', sub: { locked_on: addDays(today, -5) } },
    {
      name: 'Laukur ehf.',
      site: 'laukur',
      sub: {
        cancel_requested_at: at(addDays(today, -3)),
        cancel_on: addDays(nextMonth, -1),
        cancel_reason: 'Annað',
        cancel_note: 'Við hættum rekstri um áramótin.',
        next_charge_on: null,
      },
    },
    {
      name: 'Paprika slf.',
      site: 'paprika',
      cards: [],
      invited: true,
      paid: 0,
      sub: { next_charge_on: null },
    },
    {
      name: 'Agúrka ehf.',
      site: 'agurka',
      sub: { paused_on: thisMonth, next_charge_on: null },
    },
    {
      name: 'Blómkál ehf.',
      site: 'blomkal',
      sub: {
        cancel_on: addDays(thisMonth, -1),
        ended_on: addDays(thisMonth, -1),
        cancel_reason: 'Þurfum ekki vefinn lengur',
        next_charge_on: null,
      },
    },
    {
      // Its main card runs out at the end of this month.
      name: 'Sellerí ehf.',
      site: 'selleri',
      sub: { plan_months: 12, next_charge_on: addMonths(thisMonth, 4) },
      cards: [{ ...visa, expMonth: Number(today.slice(5, 7)), expYear: year }],
      paid: 1,
    },
    { name: 'Spínat ehf.', site: 'spinat' },
    {
      name: 'Steinselja slf.',
      site: 'steinselja',
      sub: {
        plan_months: 6,
        pending_price_ore: 45_000,
        pending_price_from: addMonths(nextMonth, 1),
        next_charge_on: addMonths(thisMonth, 2),
      },
      paid: 1,
    },
  ]
  if (variant === 'many') {
    for (let i = 1; i <= 20; i++) {
      const n = String(i).padStart(2, '0')
      specs.push({ name: `Baun ${n} ehf.`, site: `baun-${n}`, paid: 0 })
    }
  }

  const rows: string[] = []
  let cardId = 0
  let invoiceNumber = 0

  const invoice = (
    clientId: number,
    start: string,
    months: number,
    amount: number,
    reverses?: number,
  ) => {
    invoiceNumber += 1
    rows.push(
      insert('invoices', {
        number: invoiceNumber,
        client_id: clientId,
        kind: reverses === undefined ? 'invoice' : 'credit_note',
        reverses_number: reverses ?? null,
        issued_on: start,
        period_start: start,
        period_end: addMonths(start, months),
        amount_ore: amount,
        lines: JSON.stringify([{ kind: 'plan', months, from: start, amount }]),
        provider_order_id: `00000000-0000-4000-8000-${String(invoiceNumber).padStart(12, '0')}`,
        isk_rate: ISK_RATE,
        created_at: at(start),
      }),
    )
    return invoiceNumber
  }

  const log = (clientId: number, day: string, action: string, detail: object | null) => {
    rows.push(
      insert('audit_log', {
        client_id: clientId,
        actor: 'norduo@example.com',
        action,
        detail: detail && JSON.stringify(detail),
        created_at: at(day),
      }),
    )
  }

  for (const [index, spec] of (variant === 'empty' ? [] : specs).entries()) {
    const id = index + 1
    rows.push(
      insert('clients', {
        id,
        site_id: spec.site,
        name: spec.name,
        kennitala: `999999-${String(id).padStart(4, '0')}`,
        billing_email: `bokhald.${spec.site}@example.com`,
        site_url: `https://${spec.site}.example.com`,
        access_app_id: `app-${spec.site}`,
        access_policy_id: `policy-${spec.site}`,
        created_at: at(since),
      }),
      insert('subscriptions', {
        client_id: id,
        monthly_price_ore: PRICE_ORE,
        plan_months: 1,
        next_charge_on: nextMonth,
        created_at: at(since),
        ...spec.sub,
      }),
      insert('client_users', {
        client_id: id,
        email: `stjornandi.${spec.site}@example.com`,
        name: 'Stjórnandi Prufu',
        role: 'admin',
        status: spec.invited ? 'invited' : 'active',
        invited_at: spec.invited ? at(addDays(today, -2)) : null,
        invite_expires_at: spec.invited ? at(addDays(today, 28)) : null,
        last_seen_at: spec.invited ? null : at(addDays(today, -1)),
        created_at: at(since),
      }),
    )
    for (const [i, card] of (spec.cards ?? [visa]).entries()) {
      cardId += 1
      rows.push(
        insert('payment_methods', {
          id: cardId,
          client_id: id,
          provider_id: `pm_prufa_${String(cardId)}`,
          brand: card.brand,
          last4: card.last4,
          exp_month: card.expMonth,
          exp_year: card.expYear,
          is_primary: i === 0 ? 1 : 0,
          created_at: at(since),
        }),
      )
      if (i === 0) {
        rows.push(
          insert('consents', {
            client_id: id,
            payment_method_id: cardId,
            terms_version: 'v1',
            text_hash: 'prufa',
            user_email: `stjornandi.${spec.site}@example.com`,
            created_at: at(since),
          }),
        )
      }
    }
    const months = Number(spec.sub?.plan_months ?? 1)
    const amount = months === 12 ? 432_000 : months === 6 ? 228_000 : PRICE_ORE
    for (let back = (spec.paid ?? 3) - 1; back >= 0; back--) {
      invoice(id, addMonths(thisMonth, -back - (spec.sub?.failed_since ? 2 : 0)), months, amount)
    }
    if (spec.sub?.failed_since) {
      const from = String(spec.sub.failed_since)
      rows.push(
        insert('charges', {
          id: `prufa_failed_${spec.site}`,
          client_id: id,
          period_start: from,
          period_end: addMonths(from, 1),
          plan_months: 1,
          amount_ore: PRICE_ORE,
          lines: JSON.stringify([{ kind: 'plan', months: 1, from, amount: PRICE_ORE }]),
          status: 'failed',
          created_at: at(from),
        }),
      )
    }
  }

  if (variant !== 'empty') {
    // The first client has one of everything else: money off, a credit note, a long log.
    // This month, so that its numbers still follow the dates.
    const reversed = invoice(1, thisMonth, 1, PRICE_ORE)
    invoice(1, thisMonth, 1, PRICE_ORE, reversed)
    rows.push(
      insert('client_users', {
        client_id: 1,
        email: 'ritstjori.tomatur@example.com',
        role: 'editor',
        status: 'invited',
        invited_at: at(addDays(today, -4)),
        invite_expires_at: at(addDays(today, 26)),
        created_at: at(addDays(today, -4)),
      }),
      // An invite that ran out, which the daily clean-up has yet to remove.
      insert('client_users', {
        client_id: 1,
        email: 'gamli.tomatur@example.com',
        role: 'editor',
        status: 'invited',
        invited_at: at(addDays(today, -40)),
        invite_expires_at: at(addDays(today, -10)),
        created_at: at(addDays(today, -40)),
      }),
      insert('discounts', {
        client_id: 1,
        kind: 'percent',
        value: 20,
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
      insert('other_income', {
        issued_on: `${String(year)}-01-15`,
        customer: 'Radísa ehf.',
        description: 'Prufuverk',
        amount_ore: 250_000,
        created_at: at(`${String(year)}-01-15`),
      }),
      insert('charges', {
        id: 'prufa_pending_spinat',
        client_id: 11,
        period_start: thisMonth,
        period_end: nextMonth,
        plan_months: 1,
        amount_ore: PRICE_ORE,
        lines: JSON.stringify([{ kind: 'plan', months: 1, from: thisMonth, amount: PRICE_ORE }]),
        status: 'pending',
        created_at: at(today),
      }),
    )
    for (let back = 23; back >= 1; back--) {
      log(1, addDays(today, -back * 7), 'payment.succeeded', { amount: PRICE_ORE })
    }
    log(1, addDays(today, -3), 'discount.added', { label: 'Prufuafsláttur' })
    log(1, addDays(today, -2), 'user.invited', { email: 'ritstjori.tomatur@example.com' })
    log(5, addDays(today, -5), 'site.locked', null)
    rows.push(insert('invoice_counter', { id: 1, last_number: invoiceNumber }))
  }

  return [...emptySql(), ...rows, ''].join('\n')
}
