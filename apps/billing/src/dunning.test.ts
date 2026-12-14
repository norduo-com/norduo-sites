import { describe, expect, it } from 'vitest'

import { addMonths } from './dates'
import { dunningSteps } from './dunning'

describe('dunningSteps', () => {
  it('tries on day 0, 3 and 7, warns 2 days before the lock a month on', () => {
    expect(dunningSteps('2030-01-01', 1, false)).toEqual({
      tries: [
        { date: '2030-01-01', state: 'failed' },
        { date: '2030-01-04', state: 'next' },
        { date: '2030-01-08', state: 'planned' },
      ],
      warningOn: '2030-01-30',
      lockOn: '2030-02-01',
    })
  })

  it('shows every try as failed once locked', () => {
    const states = dunningSteps('2030-01-01', 1, true).tries.map((t) => t.state)
    expect(states).toEqual(['failed', 'failed', 'failed'])
  })
})

describe('addMonths', () => {
  it('keeps to the last day of a shorter month', () => {
    expect(addMonths('2030-01-31', 1)).toBe('2030-02-28')
    expect(addMonths('2030-01-15', -1)).toBe('2029-12-15')
  })
})
