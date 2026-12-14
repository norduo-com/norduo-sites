import type { DunningSteps } from '@norduo/cms/subscription'

import { addDays, addMonths } from './dates'

/** Days after the first failure that a payment is tried. */
const TRY_DAYS = [0, 3, 7]
/** The final warning goes this many days before the lock. */
const WARNING_DAYS = 2
/** How long after the first failure the site closes, and content is kept after the end. */
const LOCK_MONTHS = 1

export function dunningSteps(failedSince: string, tries: number, locked: boolean): DunningSteps {
  const lockOn = addMonths(failedSince, LOCK_MONTHS)
  return {
    tries: TRY_DAYS.map((days, i) => ({
      date: addDays(failedSince, days),
      state: locked || i < tries ? 'failed' : i === tries ? 'next' : 'planned',
    })),
    warningOn: addDays(lockOn, -WARNING_DAYS),
    lockOn,
  }
}
