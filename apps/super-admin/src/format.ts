/*
 * Amounts and dates as Icelandic writes them. Not Intl: many browsers, Chrome among them,
 * ship without Icelandic date data and answer in English.
 */
import type { TFunction } from 'i18next'

/** "1.234", and "1.234,50" when there are aurar. */
export function number(ore: number): string {
  const all = Math.abs(Math.round(ore))
  const whole = String(Math.floor(all / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  const rest = all % 100
  const sign = ore < 0 ? '−' : ''
  return `${sign}${whole}${rest ? `,${String(rest).padStart(2, '0')}` : ''}`
}

export const money = (t: TFunction, ore: number) => t('money', { amount: number(ore) })

/** The parts of a "YYYY-MM-DD" date, or of a timestamp in the browser's time zone. */
function partsOf(value: string) {
  if (value.length === 10) {
    const [year, month, day] = value.split('-').map(Number) as [number, number, number]
    return { year, month, day }
  }
  const at = new Date(value)
  return { year: at.getFullYear(), month: at.getMonth() + 1, day: at.getDate() }
}

const named = (t: TFunction, value: string, months: 'months' | 'monthsShort') => {
  const { year, month, day } = partsOf(value)
  return { day, year, month: t(`${months}.${String(month)}`) }
}

/**
 * A sentence whose last word may already end in a full stop, as short months and "ehf." do,
 * keeps only one.
 */
export const oneFullStop = (sentence: string) => sentence.replace(/(?<!\.)\.\.(?!\.)/g, '.')

/** "1. janúar 2027" */
export const longDate = (t: TFunction, value: string) => t('date.long', named(t, value, 'months'))

/** "1. jan. 2027" */
export const date = (t: TFunction, value: string) => t('date.long', named(t, value, 'monthsShort'))

/** "1. jan.", with the year when it isn't this one. */
export const dayOf = (t: TFunction, value: string) =>
  partsOf(value).year === new Date().getFullYear()
    ? t('date.short', named(t, value, 'monthsShort'))
    : date(t, value)

export const shortMonth = (t: TFunction, value: string) => named(t, value, 'monthsShort').month

/** "10:12", in the browser's time zone. */
export function time(value: string): string {
  const at = new Date(value)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${two(at.getHours())}:${two(at.getMinutes())}`
}

export const cardExpiry = (t: TFunction, card: { expMonth: number; expYear: number }) =>
  t('date.cardExpiry', {
    month: String(card.expMonth).padStart(2, '0'),
    year: String(card.expYear).slice(-2),
  })

/** Whole days from today until `day`, never below 0. */
export function daysUntil(day: string, today = new Date()): number {
  const from = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
  return Math.max(0, Math.round((Date.parse(`${day}T00:00:00Z`) - from) / 86_400_000))
}
