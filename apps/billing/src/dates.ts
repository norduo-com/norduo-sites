/* Calendar dates as "YYYY-MM-DD", worked out in UTC so no time zone can move a day. */

const toDate = (day: string) => new Date(`${day}T00:00:00Z`)
const toDay = (date: Date) => date.toISOString().slice(0, 10)

export function addDays(day: string, days: number): string {
  const date = toDate(day)
  date.setUTCDate(date.getUTCDate() + days)
  return toDay(date)
}

const lastDayOfMonth = (date: Date) =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate()

/** Day `wanted` of the month `months` after `day`'s, or its last day if it is shorter. */
function dayInMonth(day: string, months: number, wanted: number): string {
  const date = toDate(day)
  date.setUTCDate(1)
  date.setUTCMonth(date.getUTCMonth() + months)
  date.setUTCDate(Math.min(wanted, lastDayOfMonth(date)))
  return toDay(date)
}

/** The same day `months` later, or the last day of that month if it is shorter. */
export const addMonths = (day: string, months: number): string =>
  dayInMonth(day, months, toDate(day).getUTCDate())

/**
 * The day of the month a subscription is billed on, given the day a payment is due. The stored
 * `anchor` holds while the due day is that day of its month (or the month is too short for it);
 * a date that was moved, as when a pause ends, is the new anchor.
 */
export function anchorDay(due: string, anchor: number | null): number {
  const date = toDate(due)
  const day = date.getUTCDate()
  return anchor !== null && day === Math.min(anchor, lastDayOfMonth(date)) ? anchor : day
}

/** Where the period that starts on `due` ends, which is when the next payment is due. */
export const periodEnd = (due: string, months: number, anchor: number): string =>
  dayInMonth(due, months, anchor)

const COPENHAGEN = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Copenhagen',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
})

/** The date and the hour (0–23) in Copenhagen, where billing's day is counted. */
export function inCopenhagen(at: Date): { day: string; hour: number } {
  const parts = Object.fromEntries(COPENHAGEN.formatToParts(at).map((p) => [p.type, p.value]))
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) }
}
