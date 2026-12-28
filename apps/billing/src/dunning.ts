import type { DunningSteps } from '@norduo/cms/subscription'

import { addDays, addMonths } from './dates'

/** Days after the first failure that a payment is tried. */
const TRY_DAYS = [0, 3, 7]
/** The final warning goes this many days before the lock. */
const WARNING_DAYS = 2
/** How long after the first failure the site closes, and content is kept after the end. */
const LOCK_MONTHS = 1

const lockDay = (failedSince: string) => addMonths(failedSince, LOCK_MONTHS)

/** The keys in `emails_sent` of the emails about a charge, so that each goes once. */
export const failedKey = (chargeId: string, tried: number) =>
  `payment-failed:${chargeId}:${String(tried)}`
export const warningKey = (chargeId: string) => `final-warning:${chargeId}`

/**
 * The automatic try to make on `day`, after `tries` that failed; null when none is due. A run
 * that was missed is caught up by the next one, one try a run, and nothing follows the third.
 */
export function tryDue(failedSince: string, tries: number, day: string): 2 | 3 | null {
  if (tries !== 1 && tries !== 2) return null
  const days = TRY_DAYS[tries]
  if (days === undefined || day < addDays(failedSince, days)) return null
  return tries === 1 ? 2 : 3
}

/**
 * The final warning, if `day` is one to send it: from two days before the lock until the day of
 * it. A warning that is late says how many days are really left, and on the day itself none goes.
 */
export function warningDue(
  failedSince: string,
  day: string,
): { lockOn: string; daysLeft: number } | null {
  const lockOn = lockDay(failedSince)
  if (day < addDays(lockOn, -WARNING_DAYS) || day >= lockOn) return null
  const daysLeft = Math.round((Date.parse(lockOn) - Date.parse(day)) / 86_400_000)
  return { lockOn, daysLeft }
}

/** `lockedOn` is the day the site was closed, if it has been; it wins over the planned day. */
export function dunningSteps(
  failedSince: string,
  tries: number,
  lockedOn: string | null,
): DunningSteps {
  const lockOn = lockedOn ?? lockDay(failedSince)
  return {
    tries: TRY_DAYS.map((days, i) => ({
      date: addDays(failedSince, days),
      state: lockedOn || i < tries ? 'failed' : i === tries ? 'next' : 'planned',
    })),
    warningOn: addDays(lockOn, -WARNING_DAYS),
    lockOn,
  }
}
