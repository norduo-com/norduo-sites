/*
 * How the subscription screen writes money and dates, without `Intl`: many browsers have no
 * Icelandic data. Month names come from the locale file, so a caller passes its `t`.
 */

type Translate = (key: string) => string

const grouped = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.')

/** 123450 → "1.234,50 DKK"; whole amounts have no decimals. */
export function dkk(minor: number): string {
  const all = Math.abs(minor)
  const rest = all % 100
  const decimals = rest === 0 ? '' : `,${String(rest).padStart(2, '0')}`
  return `${minor < 0 ? '−' : ''}${grouped(Math.floor(all / 100))}${decimals} DKK`
}

/** 19.87 → "19,87": a number that isn't money, with Iceland's decimal comma. */
export const decimal = (n: number) => String(n).replace('.', ',')

/** The approximate amount in krónur of an amount in øre at `rate` ISK per DKK. */
export const isk = (minor: number, rate: number) =>
  `${grouped(Math.round((minor / 100) * rate))} ISK`

/** "2027-01-01" (or a timestamp on that day) → "1. janúar 2027", or "1. jan. 2027". */
export function day(t: Translate, iso: string, short = false): string {
  const [year, month, date] = iso.slice(0, 10).split('-').map(Number)
  const name = t(`subscription.${short ? 'monthsShort' : 'months'}.${String(month)}`)
  return `${String(date)}. ${name} ${String(year)}`
}

/** Calendar months from one date to another: 31 January to 28 February is one. */
export function monthsBetween(from: string, to: string): number {
  const index = (iso: string) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7))
  return index(to) - index(from)
}

/** Whole days from the reader's date to `iso`; negative once it has passed. */
export function daysUntil(iso: string, now = new Date()): number {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((Date.parse(`${iso}T00:00:00Z`) - today) / 86_400_000)
}

/** Icelandic counts 1, 21, 31 … as singular, but not 11. */
export const isSingular = (n: number) => n % 10 === 1 && n % 100 !== 11

/** 8, 2029 → "08/29". */
export const expiry = (month: number, year: number) =>
  `${String(month).padStart(2, '0')}/${String(year % 100).padStart(2, '0')}`
