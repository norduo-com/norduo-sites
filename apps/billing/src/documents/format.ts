import { addDays } from '../dates'
import { day as shortDay } from '../pay/format'
import { t, type TextKey } from './text'

/*
 * How the documents write money and dates. Money is integer øre all the way: the digits are
 * put together from the integer, never from a fraction.
 */

const grouped = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.')

/** 123400 → "1.234,00 DKK": the invoice and the receipt's rows always show both decimals. */
export function dkkExact(ore: number): string {
  const all = Math.abs(ore)
  const decimals = String(all % 100).padStart(2, '0')
  return `${ore < 0 ? '−' : ''}${grouped(Math.floor(all / 100))},${decimals} DKK`
}

/** The approximate amount in krónur at `rate` ISK per DKK, e.g. "9.600 kr.". */
export const kronur = (ore: number, rate: number) =>
  `${grouped(Math.round((ore * rate) / 100))} kr.`

/** 19.2 → "19,2". */
export const rateText = (rate: number) => String(Math.round(rate * 100) / 100).replace('.', ',')

/** The name of the month a date is in. */
export const month = (iso: string) => t(`month.${String(Number(iso.slice(5, 7)))}` as TextKey)

/** "2027-01-01" → "1. janúar 2027". */
export const longDay = (iso: string) =>
  `${String(Number(iso.slice(8, 10)))}. ${month(iso)} ${iso.slice(0, 4)}`

export { shortDay }

/**
 * The days a period covers: `end` is the day the next one starts, so the last day is the one
 * before. "1.–30. nóv. 2026", "15. nóv. – 14. des. 2026".
 */
export function periodText(start: string, end: string): string {
  const last = addDays(end, -1)
  if (start.slice(0, 7) === last.slice(0, 7)) {
    return `${String(Number(start.slice(8, 10)))}.–${shortDay(last)}`
  }
  const from = shortDay(start)
  return `${start.slice(0, 4) === last.slice(0, 4) ? from.slice(0, -5) : from} – ${shortDay(last)}`
}

/** A calendar month, which the receipt can name ("í nóvember"), or null. */
export const wholeMonth = (start: string, end: string): string | null =>
  start.endsWith('-01') && addDays(end, -1).slice(0, 7) === start.slice(0, 7) && end.endsWith('-01')
    ? month(start)
    : null
