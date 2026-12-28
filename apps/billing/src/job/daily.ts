import { drizzle } from 'drizzle-orm/d1'

import { chargeGatewayFor } from '../charge-gateway'
import { inCopenhagen } from '../dates'
import { sellerFrom } from '../documents/seller'
import type { Env } from '../env'
import { iskRate } from '../isk-rate'
import { collectCharges } from './collect'
import { emptySummary, type Job, type LiveJob, log, type Summary } from './context'
import { issueInvoices } from './invoice'
import { openCharges } from './open'
import { reconcileCharges } from './reconcile'
import { sendReminders } from './remind'
import { retryFailed } from './retry'
import { sendReceipts } from './send'

/*
 * The daily job: charge what is due and try again what failed, look up what still waits on the
 * provider, invoice what was paid, send the receipts and then the reminders about what is still
 * owed. Each phase finds its work in D1, so a run that stops anywhere is finished by the next
 * one, and running it again changes nothing. Unless `DAILY_CHARGE` is "live" (or "fake", for
 * local runs) it is a dry run: it logs what it would do and writes, charges and sends nothing.
 */

/** When the run starts, by the clock in Copenhagen. */
export const RUN_HOUR = 7

export type Outside = Omit<LiveJob, keyof Job>

/** `outside` is null for a dry run. */
export async function runDailyJob(
  job: Omit<Job, 'summary'>,
  outside: Outside | null,
): Promise<Summary> {
  const base: Job = { ...job, summary: emptySummary(!outside) }
  const live: LiveJob | null = outside && { ...base, ...outside }
  await openCharges(base, live)
  await retryFailed(base, live)
  await collectCharges(base, live)
  await reconcileCharges(base, live)
  await issueInvoices(base, !live)
  await sendReceipts(base, live)
  await sendReminders(base, live)
  log('done', { day: base.day, ...base.summary })
  return base.summary
}

/** What a live run needs, or the names of what is missing. */
export function outsideFrom(env: Env): Outside | string[] {
  const charges = chargeGatewayFor(env)
  const seller = sellerFrom(env.SELLER)
  const { EMAIL: mailer, INVOICES: bucket } = env
  if (charges && seller && mailer && bucket) {
    return { charges, seller, mailer, bucket, rate: (day) => iskRate(day) }
  }
  return [
    ...(charges ? [] : ['GATEWAY']),
    ...(seller ? [] : ['SELLER']),
    ...(mailer ? [] : ['EMAIL']),
    ...(bucket ? [] : ['INVOICES']),
  ]
}

const isOn = (env: Env) => env.DAILY_CHARGE === 'live' || env.DAILY_CHARGE === 'fake'

/** Whether money may be asked for: the daily job is on and has what it needs. */
export const mayCharge = (env: Env) => isOn(env) && !Array.isArray(outsideFrom(env))

/** The Cron Trigger's side: `at` is the time it was set for. */
export async function scheduledRun(env: Env, at: Date): Promise<Summary | null> {
  const { day, hour } = inCopenhagen(at)
  // Cron counts in UTC, so it is set for both hours 07:00 can be; the other one does nothing.
  if (hour !== RUN_HOUR) return null
  let outside: Outside | null = null
  if (isOn(env)) {
    const found = outsideFrom(env)
    // Charging without being able to invoice and send would leave money taken and no paper.
    if (Array.isArray(found)) {
      console.error('daily-charge not configured', found.join(' '))
      throw new Error(`the daily charge is on but lacks ${found.join(', ')}`)
    }
    outside = found
  }
  const summary = await runDailyJob({ db: drizzle(env.DB), day, now: () => new Date() }, outside)
  // A step that failed doesn't stop the others, but the run must not be reported as a success.
  if (summary.errors > 0) {
    throw new Error(`daily-charge: ${String(summary.errors)} step(s) failed`)
  }
  return summary
}
