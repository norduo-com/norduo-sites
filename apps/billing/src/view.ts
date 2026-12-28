import type {
  AmountLine,
  HistoryRow,
  Payment,
  PlanMonths,
  PlanOption,
  SubscriptionState,
  SubscriptionView,
} from '@norduo/cms/subscription'
import { and, asc, desc, eq, isNotNull, isNull } from 'drizzle-orm'
import type { DrizzleD1Database } from 'drizzle-orm/d1'

import { afterPaying, chargeAmount, PLAN_DISCOUNT_PERCENT, PLAN_MONTHS, planAmount } from './amount'
import { addMonths, inCopenhagen } from './dates'
import type { clients, subscriptions } from './db/schema'
import {
  charges,
  consents,
  credits,
  discounts,
  emailsSent,
  invoices,
  paymentMethods,
} from './db/schema'
import { dunningSteps, failedKey } from './dunning'

/** How long a site's content is kept after its subscription ends. */
const ARCHIVE_MONTHS = 24

type Client = typeof clients.$inferSelect
type Subscription = typeof subscriptions.$inferSelect

export function stateOf(sub: Subscription, hasCard: boolean): SubscriptionState {
  if (sub.lockedOn && !sub.endedOn) return 'locked'
  if (sub.endedOn) return 'ended'
  if (sub.cancelOn) return 'cancelled'
  if (sub.failedSince) return 'failed'
  if (!hasCard) return 'noCard'
  if (sub.pausedOn) return 'paused'
  return 'active'
}

/**
 * Whether the menu shows its red dot: something is owed or no card is on file, or the
 * subscription has ended. Not while the bank is deciding a payment, and not for a site Norduo
 * closed with nothing owed: there is nothing for the client to do then.
 */
export function needsAttention(
  state: SubscriptionState,
  { failing, pending }: { failing: boolean; pending: boolean },
): boolean {
  if (pending) return false
  if (state === 'failed' || state === 'noCard' || state === 'ended') return true
  return (state === 'locked' || state === 'cancelled') && failing
}

/**
 * Whether what is owed is with the bank now. A try still open on the card page is not: nothing
 * may have been asked of a card yet.
 */
export const isPending = (charge: { status: string; tryStartedAt: string | null }) =>
  charge.status === 'pending' && charge.tryStartedAt === null

export const asPlan = (months: number): PlanMonths => (months === 6 || months === 12 ? months : 1)

/** The monthly price on `day`: a pending change applies from its own date. */
export const priceOn = (sub: Subscription, day: string) =>
  sub.pendingPriceOre !== null && sub.pendingPriceFrom !== null && sub.pendingPriceFrom <= day
    ? sub.pendingPriceOre
    : sub.monthlyPriceOre

/** How an invoice is named: the year it was issued and its number in the one series. */
export const invoiceNumber = (issuedOn: string, number: number) =>
  `${issuedOn.slice(0, 4)}-${String(number).padStart(4, '0')}`

export async function subscriptionView(
  db: DrizzleD1Database,
  client: Client,
  sub: Subscription,
): Promise<SubscriptionView> {
  const id = client.id
  const [cards, consent, discountRows, creditRows, chargeRows, invoiceRows, emails] =
    await db.batch([
      db
        .select()
        .from(paymentMethods)
        .where(and(eq(paymentMethods.clientId, id), isNull(paymentMethods.removedAt)))
        .orderBy(desc(paymentMethods.isPrimary), asc(paymentMethods.id)),
      db
        .select()
        .from(consents)
        .where(eq(consents.clientId, id))
        .orderBy(desc(consents.createdAt))
        .limit(1),
      db
        .select()
        .from(discounts)
        .where(and(eq(discounts.clientId, id), isNull(discounts.removedAt)))
        .orderBy(asc(discounts.id)),
      db.select().from(credits).where(eq(credits.clientId, id)).orderBy(asc(credits.id)),
      db.select().from(charges).where(eq(charges.clientId, id)).orderBy(desc(charges.periodStart)),
      db.select().from(invoices).where(eq(invoices.clientId, id)).orderBy(desc(invoices.number)),
      db
        .select({ key: emailsSent.key })
        .from(emailsSent)
        .where(and(eq(emailsSent.clientId, id), isNotNull(emailsSent.sentAt))),
    ])

  const state = stateOf(sub, cards.length > 0)
  const nextPlan = asPlan(sub.pendingPlanMonths ?? sub.planMonths)
  const active = discountRows.map((d) => ({ ...d }))
  const owned = creditRows.map((c) => ({ ...c, label: c.reason }))
  /** The unpaid charge, while one is owed. */
  // A payment being tried on the card page is still owed until the bank answers.
  const owed = sub.failedSince
    ? chargeRows.find((c) => c.status === 'failed' || c.status === 'pending')
    : undefined

  /*
   * The exchange rate for amounts with no invoice of their own, and the day it is from. A
   * charge stores the rate, so its day is the rate's; an invoice with no charge has only its
   * own. A credit note repeats an older rate under a newer date, so it isn't asked.
   */
  const dayOf = (timestamp: string) => inCopenhagen(new Date(timestamp)).day
  const rate = ((): { iskRate: number; day: string } | null => {
    if (owed?.iskRate != null) return { iskRate: owed.iskRate, day: dayOf(owed.createdAt) }
    for (const i of invoiceRows) {
      if (i.kind !== 'invoice' || i.iskRate === null) continue
      const charge = chargeRows.find((c) => c.id === i.chargeId)
      return { iskRate: i.iskRate, day: charge ? dayOf(charge.createdAt) : i.issuedOn }
    }
    return null
  })()

  const payment = ((): Payment | null => {
    // Money owed stays on screen after a cancellation too.
    if (state === 'failed' || state === 'cancelled') {
      return owed && sub.failedSince
        ? { date: sub.failedSince, lines: owed.lines, total: owed.amountOre }
        : null
    }
    if (state === 'locked') {
      if (!owed || !sub.failedSince) return null
      const lines: AmountLine[] = [...owed.lines]
      let total = owed.amountOre
      // A monthly plan pays the unpaid month and the new one; 6 and 12 months already cover it.
      if (owed.planMonths === 1) {
        const from = owed.periodEnd
        const left = afterPaying(owed.lines, active, owned)
        const next = chargeAmount({
          monthlyOre: priceOn(sub, from),
          months: 1,
          from,
          ...left,
        })
        lines.push(...next.lines)
        total += next.total
      }
      return { date: sub.failedSince, lines, total }
    }
    // Without a card, paused or ended, nothing is scheduled.
    if (state !== 'active') return null
    const date = sub.nextChargeOn
    if (!date) return null
    const amount = chargeAmount({
      monthlyOre: priceOn(sub, date),
      months: nextPlan,
      from: date,
      discounts: active,
      credits: owned,
    })
    return { date, ...amount }
  })()

  // The plans cost what the next charge would, or what they cost today if none is ahead.
  const today = inCopenhagen(new Date()).day
  const monthly = priceOn(
    sub,
    sub.nextChargeOn && sub.nextChargeOn > today ? sub.nextChargeOn : today,
  )
  const plans: PlanOption[] = PLAN_MONTHS.map((months) => {
    const total = planAmount(monthly, months)
    return {
      months,
      discountPercent: PLAN_DISCOUNT_PERCENT[months],
      total,
      perMonth: Math.round(total / months),
      saved: monthly * months - total,
    }
  })

  const paid: HistoryRow[] = invoiceRows.map((i) => ({
    number: invoiceNumber(i.issuedOn, i.number),
    date: i.issuedOn,
    periodStart: i.periodStart,
    periodEnd: i.periodEnd,
    amount: i.amountOre,
    reference: i.providerOrderId,
    status: i.kind === 'credit_note' ? 'credit' : 'paid',
    iskRate: i.iskRate,
  }))
  const unpaid: HistoryRow[] = owed
    ? [
        {
          number: null,
          date: sub.failedSince ?? owed.periodStart,
          periodStart: owed.periodStart,
          periodEnd: owed.periodEnd,
          amount: owed.amountOre,
          reference: owed.providerOrderId,
          status: owed.status === 'pending' ? 'pending' : 'failed',
          iskRate: owed.iskRate,
        },
      ]
    : []

  const latestConsent = consent[0]
  const dunning = (() => {
    if (!owed || !sub.failedSince || state === 'ended') return null
    const lockedOn = state === 'locked' ? sub.lockedOn : null
    const steps = dunningSteps(sub.failedSince, sub.failedTries, lockedOn)
    const told = new Set(emails.map((e) => e.key))
    return {
      ...steps,
      tries: steps.tries.map((t, i) => ({ ...t, emailed: told.has(failedKey(owed.id, i + 1)) })),
    }
  })()
  const pending = owed !== undefined && isPending(owed)

  return {
    state,
    currency: 'DKK',
    iskRate: rate?.iskRate ?? null,
    iskRateDate: rate?.day ?? null,
    billingEmail: client.billingEmail,
    holder: client.name,
    planMonths: asPlan(sub.planMonths),
    pendingPlanMonths: sub.pendingPlanMonths === null ? null : asPlan(sub.pendingPlanMonths),
    nextChargeOn: sub.nextChargeOn,
    plans,
    payment,
    failedTries: sub.failedTries,
    pending,
    attention: needsAttention(state, { failing: sub.failedSince !== null, pending }),
    dunning,
    lockedOn: sub.lockedOn,
    cancelOn: sub.cancelOn,
    contentKeptUntil: sub.endedOn ? addMonths(sub.endedOn, ARCHIVE_MONTHS) : null,
    // Sorted primary first, so the first one is the card charged even if none is marked.
    cards: cards.map((c, i) => ({
      id: c.id,
      brand: c.brand,
      last4: c.last4,
      expMonth: c.expMonth,
      expYear: c.expYear,
      primary: i === 0,
    })),
    consent: latestConsent
      ? { at: latestConsent.createdAt, termsVersion: latestConsent.termsVersion }
      : null,
    discounts: discountRows.map((d) => ({
      id: d.id,
      label: d.label,
      kind: d.kind,
      value: d.value,
      paymentsTotal: d.paymentsTotal,
      paymentsUsed: d.paymentsUsed,
    })),
    credits: creditRows.map((c) => {
      const used = c.usedOre >= c.amountOre
      // What is left of it; once all of it is used, what it was.
      return {
        id: c.id,
        label: c.reason,
        amount: used ? c.amountOre : c.amountOre - c.usedOre,
        used,
      }
    }),
    history: [...unpaid, ...paid],
  }
}
