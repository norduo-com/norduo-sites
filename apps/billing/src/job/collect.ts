import { and, asc, desc, eq, isNull, lt, ne, or, sql } from 'drizzle-orm'

import { consumeLines } from '../card'
import { appendAuditIf } from '../db/append'
import { type ChargeAttempt, charges, clients, paymentMethods, subscriptions } from '../db/schema'
import { type ChargingJob, type Job, type LiveJob, log, step } from './context'

/*
 * Phase 2: take the money for the job's pending charges, on the primary card and then the
 * backups. The provider takes no idempotency key, so a run that died is never trusted to know
 * what it did: the order's id is stored before anything is paid, every payment is written down
 * before it is asked for, and the order is looked up before another is asked. The webhook
 * settles charges through the same functions (`reconcile.ts`).
 */

/**
 * How long a run holds a charge. A cron run can't last past 15 minutes, so a claim that has
 * lapsed belongs to a run that is gone, and what it asked the provider for has had its answer.
 */
export const CLAIM_MS = 20 * 60 * 1000

/**
 * A payment undecided for this long won't decide itself, and no other card is tried while it
 * may still go through: the run is failed, so that a person looks.
 */
const STUCK_MS = 2 * 24 * 60 * 60 * 1000

export type Charge = typeof charges.$inferSelect

/**
 * Which charges are the job's to collect (with the charge's subscription joined): a failing
 * subscription's are the card page's and the retries'.
 */
export const collectedByTheJob = sql<number>`(${charges.attempts} is not null
  and ${charges.tryStartedAt} is null and ${subscriptions.failedSince} is null)`

const openChargesOfTheJob = (job: Job) =>
  job.db
    .select({ id: charges.id })
    .from(charges)
    .innerJoin(subscriptions, eq(subscriptions.clientId, charges.clientId))
    .where(and(eq(charges.status, 'pending'), collectedByTheJob))
    .orderBy(asc(charges.createdAt), asc(charges.id))

/** Takes the charge for this run, and reads it as it is once taken. */
export async function claim(job: Job, id: string): Promise<Charge | null> {
  const now = job.now()
  const taken = await job.db
    .update(charges)
    .set({ claimedUntil: new Date(now.getTime() + CLAIM_MS).toISOString() })
    .where(
      and(
        eq(charges.id, id),
        eq(charges.status, 'pending'),
        or(isNull(charges.claimedUntil), lt(charges.claimedUntil, now.toISOString())),
      ),
    )
    .run()
  if (taken.meta.changes !== 1) return null
  const [charge] = await job.db.select().from(charges).where(eq(charges.id, id))
  return charge ?? null
}

/**
 * Says so when a charge has waited on the provider for too long, counting from `since`: the
 * charge's own age for the job's, but when the try began for one tried later.
 */
export function reportStuck(job: Job, charge: Charge, since = charge.createdAt) {
  if (job.now().getTime() - Date.parse(since) > STUCK_MS) {
    job.summary.errors += 1
    console.error('daily-charge stuck', JSON.stringify({ charge: charge.id }))
  }
}

/** Gives back a charge whose state is known: a later run may look at it at once. */
const release = async (job: Job, id: string) => {
  await job.db.update(charges).set({ claimedUntil: null }).where(eq(charges.id, id))
}

/** Holds while the charge is still open, so what settles it is written once. */
const stillPending = (id: string) =>
  sql`exists (select 1 from charges where id = ${id} and status = 'pending')`

/**
 * The money is taken, or none was asked: the period is paid and the next one is due at its end.
 * A charge that was given up as failed is settled too, since the money is in. Written once,
 * however many find it paid. `orderId` is the order that took it, when the caller looked it up.
 */
export async function settle(job: Job, charge: Charge, cardId: number | null, orderId?: string) {
  const at = job.now().toISOString()
  const guard = sql`exists (select 1 from charges where id = ${charge.id} and status != 'succeeded')`
  await job.db.batch([
    appendAuditIf(
      job.db,
      {
        clientId: charge.clientId,
        actor: 'system',
        action: 'charge.succeeded',
        detail: { charge: charge.id, amountOre: charge.amountOre },
        createdAt: at,
      },
      guard,
    ),
    ...consumeLines(job.db, charge.lines, guard),
    job.db
      .update(subscriptions)
      .set({
        // A cancelled subscription has no next payment, and a late payment moves none back.
        nextChargeOn: sql`case when ${subscriptions.cancelOn} is null
          then max(coalesce(${subscriptions.nextChargeOn}, ''), ${charge.periodEnd})
          else ${subscriptions.nextChargeOn} end`,
        failedSince: null,
        failedTries: 0,
      })
      .where(and(eq(subscriptions.clientId, charge.clientId), guard)),
    job.db
      .update(charges)
      .set({
        status: 'succeeded',
        paidAt: at,
        paymentMethodId: cardId,
        claimedUntil: null,
        tryStartedAt: null,
        tryId: null,
        ...(orderId ? { providerOrderId: orderId } : {}),
      })
      .where(and(eq(charges.id, charge.id), ne(charges.status, 'succeeded'))),
  ])
  job.summary.paid += 1
}

/**
 * Every card was refused. The charge is owed from today: the next tries and their emails are
 * counted from here (#206).
 */
async function refuse(job: Job, charge: Charge, cardId: number | null) {
  const at = job.now().toISOString()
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
      stillPending(charge.id),
    ),
    job.db
      .update(subscriptions)
      .set({ failedSince: job.day, failedTries: 1 })
      .where(
        and(
          eq(subscriptions.clientId, charge.clientId),
          isNull(subscriptions.failedSince),
          stillPending(charge.id),
        ),
      ),
    job.db
      .update(charges)
      .set({ status: 'failed', paymentMethodId: cardId, claimedUntil: null })
      .where(and(eq(charges.id, charge.id), eq(charges.status, 'pending'))),
  ])
  job.summary.refused += 1
}

/**
 * Forgets the payments on `order` that the provider never saw: their cards are asked again. A
 * rejected one has had its answer and is not among the order's `refused`.
 */
function seenBy(attempts: ChargeAttempt[], order: string, refused: number): ChargeAttempt[] {
  let seen = 0
  return attempts.filter((a) => a.rejected === true || a.order !== order || seen++ < refused)
}

/** A claimed charge of the job's: look its order up, and ask the next card if one is due. */
export async function collect(job: ChargingJob, charge: Charge) {
  if (charge.amountOre === 0) {
    await settle(job, charge, null)
    return
  }

  const [client] = await job.db.select().from(clients).where(eq(clients.id, charge.clientId))
  const [sub] = await job.db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.clientId, charge.clientId))
  if (!client || !sub) return
  const cards = await job.db
    .select()
    .from(paymentMethods)
    .where(and(eq(paymentMethods.clientId, charge.clientId), isNull(paymentMethods.removedAt)))
    .orderBy(desc(paymentMethods.isPrimary), asc(paymentMethods.id))

  let order = charge.providerOrderId
  let attempts = charge.attempts ?? []

  const waits = async () => {
    job.summary.waiting += 1
    await release(job, charge.id)
    reportStuck(job, charge)
  }

  for (let first = true; ; first = false) {
    const state = order ? await job.charges.order(order) : null
    if (state?.paid) {
      await settle(job, charge, attempts.at(-1)?.card ?? null)
      return
    }
    if (state?.inFlight) {
      await waits()
      return
    }
    if (first && order && state) attempts = seenBy(attempts, order, state.refused)

    // Nothing has been asked yet, and since the charge was made it has become one not to ask for.
    const withdrawn =
      cards.length === 0 ||
      [sub.pausedOn, sub.lockedOn, sub.cancelOn, sub.endedOn].some((on) => on !== null)
    if (attempts.length === 0 && withdrawn) {
      await job.db
        .delete(charges)
        .where(and(eq(charges.id, charge.id), eq(charges.status, 'pending')))
      return
    }

    const card = cards.find((c) => !attempts.some((a) => a.card === c.id))
    if (!card) {
      await refuse(job, charge, attempts.at(-1)?.card ?? null)
      return
    }
    if (!order || state?.closed) {
      order = await job.charges.createOrder({
        reference: charge.id,
        amountOre: charge.amountOre,
        customerId: client.providerCustomerId,
      })
      await job.db.update(charges).set({ providerOrderId: order }).where(eq(charges.id, charge.id))
    }
    const attempt: ChargeAttempt = { card: card.id, order }
    attempts = [...attempts, attempt]
    await job.db.update(charges).set({ attempts }).where(eq(charges.id, charge.id))

    const result = await job.charges.pay(order, card.providerId)
    if (result === 'rejected') {
      attempts = [...attempts.slice(0, -1), { ...attempt, rejected: true }]
      await job.db.update(charges).set({ attempts }).where(eq(charges.id, charge.id))
    }
    if (result === 'paid') {
      await settle(job, charge, card.id)
      return
    }
    if (result === 'inFlight') {
      // The answer is often there a moment later; if not, a later run or the webhook has it.
      if ((await job.charges.order(order)).paid) await settle(job, charge, card.id)
      else await waits()
      return
    }
  }
}

export async function collectCharges(job: Job, live: LiveJob | null) {
  for (const { id } of await openChargesOfTheJob(job)) {
    if (!live) {
      log('would collect', { charge: id })
      continue
    }
    // A failure keeps the claim: the provider may still be working on what was asked of it.
    await step(job, { phase: 'collect', charge: id }, async () => {
      const charge = await claim(job, id)
      if (charge) await collect(live, charge)
    })
  }
}
