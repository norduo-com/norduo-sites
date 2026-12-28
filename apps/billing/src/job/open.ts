import { and, asc, eq, isNotNull, isNull, lte, sql } from 'drizzle-orm'

import { chargeAmount } from '../amount'
import { anchorDay, periodEnd } from '../dates'
import { charges, credits, discounts, paymentMethods, subscriptions } from '../db/schema'
import { asPlan, priceOn } from '../view'
import { type Job, type LiveJob, log, step } from './context'

/*
 * Phase 1: a charge for every payment that is due. Nothing is asked of the provider here; the
 * row is what the next phases work from. Its id is made from the client and the period, so a
 * period is charged once however often this runs.
 */

export const chargeId = (clientId: number, periodStart: string) =>
  `ch_${String(clientId)}_${periodStart}`

/**
 * Due, and nothing holds it back. A failing payment has its own days (#206); a paused, closed,
 * cancelled or ended subscription gets no new period.
 */
const dueSubscriptions = (job: Job) =>
  job.db
    .select()
    .from(subscriptions)
    .where(
      and(
        isNotNull(subscriptions.nextChargeOn),
        lte(subscriptions.nextChargeOn, job.day),
        isNull(subscriptions.failedSince),
        isNull(subscriptions.pausedOn),
        isNull(subscriptions.lockedOn),
        isNull(subscriptions.cancelOn),
        isNull(subscriptions.endedOn),
      ),
    )
    .orderBy(asc(subscriptions.clientId))

type Subscription = typeof subscriptions.$inferSelect

async function open(
  job: Job,
  sub: Subscription,
  live: LiveJob | null,
  rate: () => Promise<number | null>,
) {
  const periodStart = sub.nextChargeOn
  if (!periodStart) return
  const id = chargeId(sub.clientId, periodStart)
  const [existing] = await job.db.select({ id: charges.id }).from(charges).where(eq(charges.id, id))
  if (existing) return

  const [discountRows, creditRows, cards] = await job.db.batch([
    job.db
      .select()
      .from(discounts)
      .where(and(eq(discounts.clientId, sub.clientId), isNull(discounts.removedAt)))
      .orderBy(asc(discounts.id)),
    job.db
      .select()
      .from(credits)
      .where(eq(credits.clientId, sub.clientId))
      .orderBy(asc(credits.id)),
    job.db
      .select({ id: paymentMethods.id })
      .from(paymentMethods)
      .where(and(eq(paymentMethods.clientId, sub.clientId), isNull(paymentMethods.removedAt))),
  ])

  const months = asPlan(sub.pendingPlanMonths ?? sub.planMonths)
  const price = priceOn(sub, periodStart)
  const { lines, total } = chargeAmount({
    monthlyOre: price,
    months,
    from: periodStart,
    discounts: discountRows,
    credits: creditRows.map((c) => ({ ...c, label: c.reason })),
  })
  // Without a card there is nothing to try: it stays due, and is charged once a card is saved.
  if (total > 0 && cards.length === 0) {
    job.summary.noCard += 1
    log('no card', { clientId: sub.clientId, periodStart })
    return
  }

  const anchor = anchorDay(periodStart, sub.anchorDay)
  job.summary.opened += 1
  if (!live) {
    log('would charge', { clientId: sub.clientId, periodStart, months, amountOre: total })
    return
  }

  const priceApplies = sub.pendingPriceFrom !== null && sub.pendingPriceFrom <= periodStart
  await job.db.batch([
    // The pending plan and price apply with the charge that first uses them.
    job.db
      .update(subscriptions)
      .set({
        planMonths: months,
        pendingPlanMonths: null,
        monthlyPriceOre: price,
        ...(priceApplies ? { pendingPriceOre: null, pendingPriceFrom: null } : {}),
        anchorDay: anchor,
      })
      .where(
        and(
          eq(subscriptions.id, sub.id),
          eq(subscriptions.nextChargeOn, periodStart),
          sql`not exists (select 1 from charges where id = ${id})`,
        ),
      ),
    job.db
      .insert(charges)
      .values({
        id,
        clientId: sub.clientId,
        periodStart,
        periodEnd: periodEnd(periodStart, months, anchor),
        planMonths: months,
        amountOre: total,
        lines,
        status: 'pending',
        iskRate: await rate(),
        attempts: [],
        createdAt: job.now().toISOString(),
      })
      .onConflictDoNothing(),
  ])
}

export async function openCharges(job: Job, live: LiveJob | null) {
  // One rate for the whole run, asked for only if something is charged.
  let asked: Promise<number | null> | undefined
  const rate = () => (asked ??= live ? live.rate(job.day) : Promise.resolve(null))
  for (const sub of await dueSubscriptions(job)) {
    await step(job, { phase: 'open', clientId: sub.clientId }, () => open(job, sub, live, rate))
  }
}
