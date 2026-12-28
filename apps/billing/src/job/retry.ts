import type { RetryResult } from '@norduo/cms/subscription'
import { and, count, eq, gt, inArray, isNotNull, isNull, type SQL, sql } from 'drizzle-orm'

import { owedCharge, releaseAbandoned } from '../card'
import { appendAuditIf } from '../db/append'
import { auditLog, charges, paymentMethods, type Retry, subscriptions } from '../db/schema'
import { tryDue } from '../dunning'
import { collectCharge } from './collect'
import { type ChargingJob, type Job, type LiveJob, log, step } from './context'

/*
 * Another round of payments on a failed charge: the automatic tries on the 3rd and 7th day, and
 * the one a client asks for in Áskrift. Both only make the charge pending again; collecting it
 * is the same as ever (`collect.ts`).
 */

/**
 * Makes a failed charge pending, with no payments asked yet. False when something else had it
 * first: another run, the button or the card page. A charge being tried is never taken twice.
 */
async function reopen(
  job: Job,
  { id, clientId }: { id: string; clientId: number },
  retry: Retry,
  when?: SQL,
  actor?: string,
) {
  const open = and(eq(charges.id, id), eq(charges.status, 'failed'), when)
  const update = job.db
    .update(charges)
    .set({ status: 'pending', retry, attempts: [], claimedUntil: null })
    .where(open)
  if (actor === undefined) return (await update.run()).meta.changes === 1
  const [, taken] = await job.db.batch([
    appendAuditIf(
      job.db,
      {
        clientId,
        actor,
        action: 'charge.retried',
        detail: { charge: id },
        createdAt: retry.at,
      },
      sql`exists (select 1 from charges where id = ${id} and status = 'failed')`,
    ),
    update,
  ])
  return taken.meta.changes === 1
}

/** Failing subscriptions that have automatic tries left, and an open site. */
const failing = (job: Job) =>
  job.db
    .select()
    .from(subscriptions)
    .where(
      and(
        isNotNull(subscriptions.failedSince),
        inArray(subscriptions.failedTries, [1, 2]),
        isNull(subscriptions.pausedOn),
        isNull(subscriptions.lockedOn),
        isNull(subscriptions.endedOn),
      ),
    )

/** The job's phase: takes up the charges whose next try is today, for `collect` to make. */
export async function retryFailed(job: Job, live: LiveJob | null) {
  for (const sub of await failing(job)) {
    const next = sub.failedSince && tryDue(sub.failedSince, sub.failedTries, job.day)
    if (!next) continue
    await step(job, { phase: 'retry', clientId: sub.clientId }, async () => {
      const owed = await owedCharge(job.db, sub.clientId)
      if (!owed) return
      if (!live) {
        job.summary.retried += 1
        log('would retry', { charge: owed.id, try: next })
        return
      }
      // Only while the try is still to be made: a run that went first may have made it.
      const unmade = sql`exists (select 1 from subscriptions
        where client_id = ${sub.clientId} and failed_tries = ${sub.failedTries})`
      if (await reopen(job, owed, { try: next, at: job.now().toISOString() }, unmade)) {
        job.summary.retried += 1
      }
    })
  }
}

/**
 * How often a client may ask in 24 hours. Every ask goes to every saved card, and card networks
 * limit how often a declined one is asked again.
 */
export const RETRIES_PER_DAY = 5

const askedToday = async (job: Job, clientId: number) => {
  const since = new Date(job.now().getTime() - 24 * 60 * 60 * 1000).toISOString()
  const [row] = await job.db
    .select({ n: count() })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.clientId, clientId),
        eq(auditLog.action, 'charge.retried'),
        gt(auditLog.createdAt, since),
      ),
    )
  return row?.n ?? 0
}

/**
 * "Reyna greiðslu aftur": charges what is owed now, on the saved cards. It is not one of the
 * three automatic tries. A closed site is not charged here: reopening takes its own payment.
 */
export async function retryNow(
  job: ChargingJob,
  clientId: number,
  email: string,
): Promise<RetryResult> {
  const [sub] = await job.db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.clientId, clientId))
  if (!sub?.failedSince || sub.lockedOn || sub.endedOn) return 'unavailable'
  const cards = await job.db
    .select({ id: paymentMethods.id })
    .from(paymentMethods)
    .where(and(eq(paymentMethods.clientId, clientId), isNull(paymentMethods.removedAt)))
  if (cards.length === 0) return 'unavailable'
  if ((await askedToday(job, clientId)) >= RETRIES_PER_DAY) return 'tooMany'

  // A try on the card page that was walked away from would otherwise still hold the charge.
  await releaseAbandoned(job.db, clientId, job.now())
  const owed = await owedCharge(job.db, clientId)
  if (!owed) return 'unavailable'
  const retry: Retry = { try: null, at: job.now().toISOString() }
  if (!(await reopen(job, owed, retry, undefined, email))) return 'unavailable'

  const now = async () => (await job.db.select().from(charges).where(eq(charges.id, owed.id)))[0]
  try {
    await collectCharge(job, owed.id)
  } catch (error) {
    console.error('retry', error instanceof Error ? error.message : String(error))
    // Nothing was asked of a card, so nothing is on its way: it is failed again, as it was.
    if ((await now())?.attempts?.length === 0) {
      await job.db
        .update(charges)
        .set({ status: 'failed', claimedUntil: null, retry: null })
        .where(and(eq(charges.id, owed.id), eq(charges.status, 'pending')))
      return 'unavailable'
    }
  }
  const status = (await now())?.status
  return status === 'succeeded' ? 'paid' : status === 'failed' ? 'declined' : 'pending'
}
