import type { DunningSteps } from '@norduo/cms/subscription'

import { addDays, addMonths } from './dates'

/** Days after the first failure that a payment is tried. */
const TRY_DAYS = [0, 3, 7]
/** The final warning goes this many days before the lock. */
const WARNING_DAYS = 2
/** How long after the first failure the site closes, and content is kept after the end. */
const LOCK_MONTHS = 1

/** `lockedOn` is the day the site was closed, if it has been; it wins over the planned day. */
export function dunningSteps(
  failedSince: string,
  tries: number,
  lockedOn: string | null,
): DunningSteps {
  const lockOn = lockedOn ?? addMonths(failedSince, LOCK_MONTHS)
  return {
    tries: TRY_DAYS.map((days, i) => ({
      date: addDays(failedSince, days),
      state: lockedOn || i < tries ? 'failed' : i === tries ? 'next' : 'planned',
    })),
    warningOn: addDays(lockOn, -WARNING_DAYS),
    lockOn,
  }
}
