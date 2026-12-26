import { describe, expect, it } from 'vitest'

import is from '../locales/is/subscription.json'
import { day, daysUntil, decimal, dkk, expiry, isk, isSingular, monthsBetween } from './format'

const t = (key: string) => {
  const [, group, month] = key.split('.') as [string, 'months' | 'monthsShort', '1']
  return is[group][month]
}

describe('subscription formats', () => {
  it('writes amounts in Danish kroner from øre', () => {
    expect(dkk(123_450)).toBe('1.234,50 DKK')
    expect(dkk(50_000)).toBe('500 DKK')
    expect(dkk(-1_000_005)).toBe('−10.000,05 DKK')
    expect(dkk(0)).toBe('0 DKK')
  })

  it('writes the approximate amount in krónur', () => {
    expect(isk(50_000, 19.87)).toBe('9.935 ISK')
  })

  it('writes an exchange rate with a decimal comma', () => {
    expect([decimal(19.87), decimal(20)]).toEqual(['19,87', '20'])
  })

  it('writes Icelandic dates from a date or a timestamp', () => {
    expect(day(t, '2027-01-01')).toBe('1. janúar 2027')
    expect(day(t, '2026-12-09T07:00:00.000Z', true)).toBe('9. des. 2026')
  })

  it('counts the calendar months a period spans', () => {
    expect(monthsBetween('2027-01-31', '2027-02-28')).toBe(1)
    expect(monthsBetween('2026-12-08', '2027-06-08')).toBe(6)
    expect(monthsBetween('2027-03-01', '2028-03-01')).toBe(12)
  })

  it('counts days from the reader’s own date', () => {
    const lateEvening = new Date(2027, 0, 1, 23, 59)
    expect(daysUntil('2027-01-01', lateEvening)).toBe(0)
    expect(daysUntil('2027-02-01', lateEvening)).toBe(31)
  })

  it('counts 21 as singular, 11 not', () => {
    expect([1, 2, 11, 21].map(isSingular)).toEqual([true, false, false, true])
  })

  it('writes a card’s expiry', () => {
    expect(expiry(8, 2029)).toBe('08/29')
  })
})
