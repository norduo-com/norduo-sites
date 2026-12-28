import type { DrizzleD1Database } from 'drizzle-orm/d1'

import type { ChargeGateway } from '../charge-gateway'
import type { Seller } from '../documents/seller'
import type { Mailer } from '../mailer'

/** What the run did, or in a dry run would have done. Logged at its end. */
export interface Summary {
  dryRun: boolean
  opened: number
  /** Failed charges taken up again for their next try. */
  retried: number
  paid: number
  refused: number
  waiting: number
  noCard: number
  invoiced: number
  emailed: number
  /** Steps that failed: they are tried again by the next run. */
  errors: number
}

export const emptySummary = (dryRun: boolean): Summary => ({
  dryRun,
  opened: 0,
  retried: 0,
  paid: 0,
  refused: 0,
  waiting: 0,
  noCard: 0,
  invoiced: 0,
  emailed: 0,
  errors: 0,
})

/** What every phase of the daily job works with. */
export interface Job {
  db: DrizzleD1Database
  /** The billing day, "YYYY-MM-DD", in Copenhagen. */
  day: string
  now: () => Date
  summary: Summary
}

/** What settling a charge needs: the provider, to look its order up and to ask for money. */
export interface ChargingJob extends Job {
  charges: ChargeGateway
}

/** What a run that is not dry also needs: everything that leaves the database. */
export interface LiveJob extends ChargingJob {
  mailer: Mailer
  bucket: R2Bucket
  seller: Seller
  rate: (day: string) => Promise<number | null>
}

/** Ids only: a log line never carries a name or an address. */
export const log = (event: string, detail: Record<string, unknown>) => {
  console.log('daily-charge', event, JSON.stringify(detail))
}

/** One item's failure is logged and counted, and the run goes on with the next. */
export async function step(job: Job, what: Record<string, unknown>, work: () => Promise<void>) {
  try {
    await work()
  } catch (error) {
    job.summary.errors += 1
    console.error(
      'daily-charge error',
      JSON.stringify(what),
      error instanceof Error ? error.message : String(error),
    )
  }
}
