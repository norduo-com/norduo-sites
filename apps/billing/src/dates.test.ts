import { describe, expect, it } from 'vitest'

import { addMonths, anchorDay, inCopenhagen, periodEnd } from './dates'

describe('a month later', () => {
  it.each([
    ['2027-01-31', 1, '2027-02-28'],
    ['2028-01-31', 1, '2028-02-29'],
    ['2027-03-31', 1, '2027-04-30'],
    ['2028-02-29', 12, '2029-02-28'],
    ['2027-12-15', 1, '2028-01-15'],
  ])('%s + %i is %s', (day, months, expected) => {
    expect(addMonths(day, months)).toBe(expected)
  })
})

describe('the billing day of the month', () => {
  it('is kept through a month too short for it', () => {
    expect(anchorDay('2027-02-28', 31)).toBe(31)
    expect(periodEnd('2027-02-28', 1, 31)).toBe('2027-03-31')
    expect(anchorDay('2028-02-29', 30)).toBe(30)
  })

  it('moves with a date that was moved', () => {
    expect(anchorDay('2027-03-12', 31)).toBe(12)
    expect(anchorDay('2027-03-12', null)).toBe(12)
  })
})

describe('the time in Copenhagen', () => {
  it.each([
    ['2027-07-01T05:00:00Z', '2027-07-01', 7],
    ['2027-12-01T06:00:00Z', '2027-12-01', 7],
    ['2027-12-31T23:30:00Z', '2028-01-01', 0],
  ])('%s is %s at %i', (at, day, hour) => {
    expect(inCopenhagen(new Date(at))).toEqual({ day, hour })
  })
})
