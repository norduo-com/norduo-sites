import { and, asc, eq, gt, isNull, lt, lte, or, sql } from 'drizzle-orm'

import { releaseAbandoned } from '../card'
import type { OrderState } from '../charge-gateway'
import { appendAuditIf } from '../db/append'
import { cardLinks, charges, subscriptions } from '../db/schema'
import { type Charge, claim, collect, collectedByTheJob, reportStuck, settle } from './collect'
import { type ChargingJob, type Job, type LiveJob, log, step } from './context'

/*
 * What the provider's orders say about a charge, applied. The webhook comes here with the order
 * an event named, and the daily job with the pending charges it doesn't collect. Neither acts on
 * what it was told: the order is looked up, and its state now is what counts. So events that
 * arrive twice, late or out of order end where the job's own look-up would.
 */

/** A pending charge younger than this may still be in the making. */
export const RECONCILE_AFTER_MS = 60 * 60 * 1000

/** Time for a card page save that began just before its link ran out. */
const SAVE_GRACE_MS = 60 * 1000

/** 'later': somebody else holds the charge, so the order has to be looked at again. */
export type Outcome = 'done' | 'later'

const chargesAndWhose = (job: Job) =>
  job.db
    .select({ charge: charges, ofTheJob: collectedByTheJob })
    .from(charges)
    .innerJoin(subscriptions, eq(subscriptions.clientId, charges.clientId))

/**
 * Whether the card page may still be finishing the try that holds this charge. Settling it under
 * that try would leave the card unsaved, so it waits until no link from before the try can run.
 */
async function onCardPage(job: Job, charge: Charge): Promise<boolean> {
  if (!charge.tryStartedAt) return false
  const [link] = await job.db
    .select({ id: cardLinks.id })
    .from(cardLinks)
    .where(
      and(
        eq(cardLinks.clientId, charge.clientId),
        lte(cardLinks.createdAt, charge.tryStartedAt),
        gt(cardLinks.expiresAt, new Date(job.now().getTime() - SAVE_GRACE_MS).toISOString()),
      ),
    )
    .limit(1)
  return link !== undefined
}

/**
 * Money that doesn't fit the charge: taken a second time, or of another amount. Nothing here puts
 * it right, so it is written down, once for each order, for a person to.
 */
async function flag(
  job: Job,
  charge: Charge,
  orderId: string,
  action: 'charge.paid_twice' | 'charge.amount_differs',
) {
  await appendAuditIf(
    job.db,
    {
      clientId: charge.clientId,
      actor: 'system',
      action,
      detail: { charge: charge.id, order: orderId },
      createdAt: job.now().toISOString(),
    },
    sql`not exists (select 1 from audit_log
      where action = ${action} and json_extract(detail, '$.order') = ${orderId})`,
  )
  job.summary.errors += 1
  console.error(action, JSON.stringify({ charge: charge.id, order: orderId }))
}

/** `orderId` has taken its money: the charge is settled, unless it was already. */
async function applyPaid(
  job: Job,
  charge: Charge,
  orderId: string,
  state: OrderState,
): Promise<Outcome> {
  if (charge.status === 'succeeded') {
    if (charge.providerOrderId !== orderId) await flag(job, charge, orderId, 'charge.paid_twice')
    return 'done'
  }
  if (state.amountOre !== charge.amountOre) {
    await flag(job, charge, orderId, 'charge.amount_differs')
    return 'done'
  }
  if (await onCardPage(job, charge)) return 'later'
  const attempt = charge.attempts?.filter((a) => a.order === orderId && !a.rejected).at(-1)
  await settle(job, charge, attempt?.card ?? null, orderId)
  return 'done'
}

/**
 * A payment the provider had taken over (no card page try holds it) and has now refused: it is
 * owed again. Its subscription is failing already, which is how the charge came to be paid from
 * outside the job, so the failure's dates and count stay. A run that claimed the charge keeps it.
 */
async function releaseRefused(job: Job, charge: Charge, orderId: string, state: OrderState) {
  if (charge.tryStartedAt || orderId !== charge.providerOrderId) return false
  if (state.inFlight || !(state.closed || state.refused > 0)) return false
  const at = job.now().toISOString()
  // The charge was read before the provider was asked: by now it may wait on another order.
  const unheld = sql`exists (select 1 from charges where id = ${charge.id} and status = 'pending'
    and provider_order_id = ${orderId} and try_started_at is null
    and (claimed_until is null or claimed_until < ${at}))`
  await job.db.batch([
    appendAuditIf(
      job.db,
      {
        clientId: charge.clientId,
        actor: 'system',
        action: 'charge.failed',
        detail: { charge: charge.id, amountOre: charge.amountOre },
        createdAt: at,
      },
      unheld,
    ),
    job.db
      .update(charges)
      .set({ status: 'failed', retry: null })
      .where(
        and(
          eq(charges.id, charge.id),
          eq(charges.status, 'pending'),
          eq(charges.providerOrderId, orderId),
          isNull(charges.tryStartedAt),
          or(isNull(charges.claimedUntil), lt(charges.claimedUntil, at)),
        ),
      ),
  ])
  return true
}

/**
 * The webhook's side: something happened to `orderId`. `charging` says whether this Worker may
 * ask for money, which it does only while the daily job is on: otherwise it records what
 * happened and leaves the next card to the job.
 */
export async function lookUpOrder(
  job: ChargingJob,
  orderId: string,
  charging: boolean,
): Promise<Outcome> {
  const state = await job.charges.order(orderId)
  if (!state.reference) return 'done'
  const [row] = await chargesAndWhose(job).where(eq(charges.id, state.reference))
  // A card check's order, or one made by hand in the provider's dashboard.
  if (!row) return 'done'
  if (state.paid) return applyPaid(job, row.charge, orderId, state)
  if (row.charge.status !== 'pending') return 'done'
  if (!row.ofTheJob) {
    await releaseRefused(job, row.charge, orderId, state)
    return 'done'
  }
  if (!charging) return 'done'
  const charge = await claim(job, row.charge.id)
  if (!charge) return 'later'
  await collect(job, charge)
  return 'done'
}

/** One pending charge the job doesn't collect, against every order made for it. */
async function reconcile(job: LiveJob, charge: Charge) {
  if (await onCardPage(job, charge)) return
  // By our reference too: a card page try that never came back told us no order id.
  const ids = new Set(await job.charges.ordersFor(charge.id))
  if (charge.providerOrderId) ids.add(charge.providerOrderId)
  const orders: { id: string; state: OrderState }[] = []
  for (const id of ids) orders.push({ id, state: await job.charges.order(id) })

  const paid = orders.filter((o) => o.state.paid)
  if (paid.length > 0) {
    let current = charge
    for (const { id, state } of paid) {
      await applyPaid(job, current, id, state)
      const [row] = await job.db.select().from(charges).where(eq(charges.id, charge.id))
      current = row ?? current
    }
    return
  }

  const own = orders.find((o) => o.id === charge.providerOrderId)
  const waitedOn = orders.find((o) => o.state.inFlight)
  if (!waitedOn) {
    // A try walked away from, with nothing taken and nothing on its way.
    if (charge.tryStartedAt) {
      await releaseAbandoned(job.db, charge.clientId, job.now())
      return
    }
    if (own && (await releaseRefused(job, charge, own.id, own.state))) return
  }
  job.summary.waiting += 1
  // A card page try may be on a charge that failed long ago. One handed over to the provider has
  // no start of its own left, so the order made for it dates it.
  const began = charge.tryStartedAt ?? (waitedOn ?? own)?.state.createdAt
  reportStuck(job, charge, began ?? charge.createdAt)
}

/**
 * The daily job's reconcile step: pending charges over an hour old that the job doesn't collect
 * (`collectCharges` looks its own up). They wait on a payment the provider didn't answer at once,
 * or on a card page try that never came back.
 */
export async function reconcileCharges(job: Job, live: LiveJob | null) {
  const now = job.now()
  const rows = await chargesAndWhose(job)
    .where(
      and(
        eq(charges.status, 'pending'),
        sql`not ${collectedByTheJob}`,
        lt(charges.createdAt, new Date(now.getTime() - RECONCILE_AFTER_MS).toISOString()),
        or(isNull(charges.claimedUntil), lt(charges.claimedUntil, now.toISOString())),
      ),
    )
    .orderBy(asc(charges.createdAt), asc(charges.id))
  for (const { charge } of rows) {
    if (!live) {
      log('would reconcile', { charge: charge.id })
      continue
    }
    await step(job, { phase: 'reconcile', charge: charge.id }, () => reconcile(live, charge))
  }
}
