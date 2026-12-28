import { and, asc, desc, eq, isNull, lt, ne, or, sql } from 'drizzle-orm'

import { consumeLines } from '../card'
import { appendAuditIf } from '../db/append'
import { type ChargeAttempt, charges, clients, paymentMethods, subscriptions } from '../db/schema'
import { type ChargingJob, type Job, type LiveJob, log, step } from './context'

/*
 * Phase 2: take the money for the job's pending charges, on the primary card and then the
 * backups. The provider takes no idempotency key, so a run that died is never trusted to know
 * what it did: the order's id is stored before anything is paid, every payment is written down
 * before it is asked for, and the order is looked up before another is asked. A retry of a
 * failed charge (`retry.ts`) is collected here too, with its list of payments started over.
 * The webhook settles charges through the same functions (`reconcile.ts`).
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
 * Which charges are the job's to collect (with the charge's subscription joined). On a failing
 * subscription only a retry is: another pending charge there is the card page's, and waits for
 * the provider's answer.
 */
export const collectedByTheJob = sql<number>`(${charges.attempts} is not null
  and ${charges.tryStartedAt} is null
  and (${subscriptions.failedSince} is null or ${charges.retry} is not null))`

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
 * charge's own age for the job's, but when the try began for one tried later (a retry's, by
 * default).
 */
export function reportStuck(
  job: Job,
  charge: Charge,
  since = charge.retry?.at ?? charge.createdAt,
) {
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
        retry: null,
        ...(orderId ? { providerOrderId: orderId } : {}),
      })
      .where(and(eq(charges.id, charge.id), ne(charges.status, 'succeeded'))),
  ])
  job.summary.paid += 1
}

/** The charge is failed again, or still, with no try under way. */
const failed = (job: Job, charge: Charge, cardId: number | null) =>
  job.db
    .update(charges)
    .set({ status: 'failed', paymentMethodId: cardId, claimedUntil: null, retry: null })
    .where(and(eq(charges.id, charge.id), eq(charges.status, 'pending')))

/**
 * Every card was refused. A first try makes the charge owed from today, which the next tries
 * and their emails are counted from. An automatic retry counts as one more; the client's own
 * changes nothing about them.
 */
async function refuse(job: Job, charge: Charge, cardId: number | null) {
  const { retry } = charge
  const at = job.now().toISOString()
  const mine = and(eq(subscriptions.clientId, charge.clientId), stillPending(charge.id))
  const counted = !retry
    ? job.db
        .update(subscriptions)
        .set({ failedSince: job.day, failedTries: 1 })
        .where(and(mine, isNull(subscriptions.failedSince)))
    : retry.try !== null
      ? job.db.update(subscriptions).set({ failedTries: retry.try }).where(mine)
      : null
  await job.db.batch([
    appendAuditIf(
      job.db,
      {
        clientId: charge.clientId,
        actor: 'system',
        action: 'charge.failed',
        detail: { charge: charge.id, amountOre: charge.amountOre, try: retry ? retry.try : 1 },
        createdAt: at,
      },
      stillPending(charge.id),
    ),
    ...(counted ? [counted] : []),
    failed(job, charge, cardId),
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

  /**
   * Writes on the charge only while it is still open: the webhook may have settled it since this
   * run took it, and then no card is to be asked again.
   */
  const note = async (values: { providerOrderId?: string; attempts?: ChargeAttempt[] }) => {
    const written = await job.db
      .update(charges)
      .set(values)
      .where(and(eq(charges.id, charge.id), eq(charges.status, 'pending')))
      .run()
    return written.meta.changes === 1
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

    // Nothing has been asked yet, and since then it has become one not to ask for. A new charge
    // is dropped. A retried one is owed all the same, so it stays failed; a cancellation or a
    // missing card doesn't stop that, but a closed site does (reopening takes its own payment),
    // and a pause stops an automatic try, not the client's own.
    const closed = sub.lockedOn !== null || sub.endedOn !== null
    const held = closed || (charge.retry?.try != null && sub.pausedOn !== null)
    if (attempts.length === 0 && charge.retry && held) {
      await failed(job, charge, charge.paymentMethodId)
      return
    }
    const withdrawn = cards.length === 0 || closed || sub.pausedOn !== null || sub.cancelOn !== null
    if (attempts.length === 0 && !charge.retry && withdrawn) {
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
    // An order with refusals that none of our listed payments made is an earlier round's: the
    // count of them says which payments the provider has seen, so each round gets its own.
    if (!order || state?.closed || (attempts.length === 0 && state && state.refused > 0)) {
      order = await job.charges.createOrder({
        reference: charge.id,
        amountOre: charge.amountOre,
        customerId: client.providerCustomerId,
      })
      if (!(await note({ providerOrderId: order }))) return
    }
    const attempt: ChargeAttempt = { card: card.id, order }
    attempts = [...attempts, attempt]
    if (!(await note({ attempts }))) return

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

/**
 * Collects one pending charge, unless another run holds it. It throws when the provider's answer
 * is unknown, and keeps the claim: the provider may still be working on what was asked of it.
 *
 * A pending charge with `retry` set is settled or refused only here (or by `claim` and
 * `collect`), never by writing its status: otherwise the try isn't counted and is made again.
 * `settle`, for money found taken, is the one exception, and clears `retry`.
 */
export async function collectCharge(job: ChargingJob, id: string) {
  const charge = await claim(job, id)
  if (charge) await collect(job, charge)
}

export async function collectCharges(job: Job, live: LiveJob | null) {
  for (const { id } of await openChargesOfTheJob(job)) {
    if (!live) {
      log('would collect', { charge: id })
      continue
    }
    await step(job, { phase: 'collect', charge: id }, () => collectCharge(live, id))
  }
}
