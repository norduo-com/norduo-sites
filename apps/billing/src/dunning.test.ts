import { describe, expect, it } from 'vitest'

import { addMonths } from './dates'
import { dunningSteps, tryDue, warningDue } from './dunning'

describe('dunningSteps', () => {
  it('tries on day 0, 3 and 7, warns 2 days before the lock a month on', () => {
    expect(dunningSteps('2030-01-01', 1, null)).toEqual({
      tries: [
        { date: '2030-01-01', state: 'failed' },
        { date: '2030-01-04', state: 'next' },
        { date: '2030-01-08', state: 'planned' },
      ],
      warningOn: '2030-01-30',
      lockOn: '2030-02-01',
    })
  })

  it('shows every try as failed once locked, and the day it actually closed', () => {
    const steps = dunningSteps('2030-01-01', 1, '2030-02-05')
    expect(steps.tries.map((t) => t.state)).toEqual(['failed', 'failed', 'failed'])
    expect(steps).toMatchObject({ lockOn: '2030-02-05', warningOn: '2030-02-03' })
  })
})

describe('tryDue', () => {
  it('tries again on the 3rd and the 7th day after the first failure', () => {
    expect(tryDue('2030-01-01', 1, '2030-01-03')).toBeNull()
    expect(tryDue('2030-01-01', 1, '2030-01-04')).toBe(2)
    expect(tryDue('2030-01-01', 2, '2030-01-07')).toBeNull()
    expect(tryDue('2030-01-01', 2, '2030-01-08')).toBe(3)
  })

  it('counts days across a month end and a leap day', () => {
    expect(tryDue('2028-02-27', 1, '2028-03-01')).toBe(2)
    expect(tryDue('2028-02-27', 1, '2028-02-29')).toBeNull()
    expect(tryDue('2030-12-28', 2, '2031-01-04')).toBe(3)
  })

  it('catches up one try at a time after missed runs', () => {
    expect(tryDue('2030-01-01', 1, '2030-01-20')).toBe(2)
  })

  it('tries nothing before a failure or after the third', () => {
    expect(tryDue('2030-01-01', 0, '2030-01-20')).toBeNull()
    expect(tryDue('2030-01-01', 3, '2030-03-01')).toBeNull()
  })
})

describe('warningDue', () => {
  it('is due from two days before the lock, a month after the first failure', () => {
    expect(warningDue('2030-01-01', '2030-01-29')).toBeNull()
    expect(warningDue('2030-01-01', '2030-01-30')).toEqual({ lockOn: '2030-02-01', daysLeft: 2 })
  })

  it('says how many days are left when it is late, and is not sent on the day itself', () => {
    expect(warningDue('2030-01-01', '2030-01-31')).toEqual({ lockOn: '2030-02-01', daysLeft: 1 })
    expect(warningDue('2030-01-01', '2030-02-01')).toBeNull()
  })

  it('keeps to the end of a shorter month', () => {
    expect(warningDue('2030-01-31', '2030-02-26')).toEqual({ lockOn: '2030-02-28', daysLeft: 2 })
  })
})

describe('addMonths', () => {
  it('keeps to the last day of a shorter month', () => {
    expect(addMonths('2030-01-31', 1)).toBe('2030-02-28')
    expect(addMonths('2030-01-15', -1)).toBe('2029-12-15')
  })
})
