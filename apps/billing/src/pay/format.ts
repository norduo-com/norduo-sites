import { t, type TextKey } from './text'

/*
 * How the card page writes money and dates: the same as Áskrift, and without `Intl`, which has
 * no Icelandic data in many browsers and on the Worker.
 */

const grouped = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.')

/** 123450 → "1.234,50 DKK"; whole amounts have no decimals. */
export function dkk(minor: number): string {
  const all = Math.abs(minor)
  const rest = all % 100
  const decimals = rest === 0 ? '' : `,${String(rest).padStart(2, '0')}`
  return `${minor < 0 ? '−' : ''}${grouped(Math.floor(all / 100))}${decimals} DKK`
}

/** The approximate amount in krónur of an amount in øre at `rate` ISK per DKK. */
export const isk = (minor: number, rate: number) =>
  `${grouped(Math.round((minor / 100) * rate))} ISK`

/** "2027-01-01" → "1. jan. 2027". */
export function day(iso: string): string {
  const [year, month, date] = iso.slice(0, 10).split('-').map(Number)
  return `${String(date)}. ${t(`month.${String(month)}` as TextKey)} ${String(year)}`
}
