import { describe, expect, it } from 'vitest'

import { afterPaying, chargeAmount, type Credit, type Discount, planAmount } from './amount'

const from = '2030-01-01'
const percent = (value: number, over: Partial<Discount> = {}): Discount => ({
  id: 1,
  label: 'Afsláttur',
  kind: 'percent',
  value,
  paymentsTotal: null,
  paymentsUsed: 0,
  ...over,
})
const amount = (value: number, over: Partial<Discount> = {}): Discount => ({
  ...percent(value, over),
  id: 2,
  kind: 'amount',
  ...over,
})
const credit = (amountOre: number, usedOre = 0, id = 1): Credit => ({
  id,
  label: 'Inneign',
  amountOre,
  usedOre,
})

const total = (input: Partial<Parameters<typeof chargeAmount>[0]>) =>
  chargeAmount({ monthlyOre: 10_000, months: 1, from, ...input }).total

describe('planAmount', () => {
  it('takes 5% off 6 months and 10% off 12', () => {
    expect(planAmount(10_000, 1)).toBe(10_000)
    expect(planAmount(10_000, 6)).toBe(57_000)
    expect(planAmount(10_000, 12)).toBe(108_000)
  })

  it('rounds to the nearest øre', () => {
    expect(planAmount(333, 6)).toBe(1898)
  })
})

describe('chargeAmount', () => {
  it('is the plan amount without discounts or credits', () => {
    expect(chargeAmount({ monthlyOre: 10_000, months: 12, from })).toEqual({
      total: 108_000,
      lines: [{ kind: 'plan', months: 12, from, amount: 108_000 }],
    })
  })

  it('takes a percentage of the plan amount, after the plan discount', () => {
    expect(total({ months: 6, discounts: [percent(10)] })).toBe(51_300)
  })

  it('takes several percentages from the same plan amount, not from each other', () => {
    expect(total({ discounts: [percent(10), percent(20, { id: 3 })] })).toBe(7_000)
  })

  it('takes a fixed discount and then the unused part of a credit', () => {
    expect(
      chargeAmount({
        monthlyOre: 10_000,
        months: 1,
        from,
        discounts: [amount(1_000)],
        credits: [credit(3_000, 500)],
      }),
    ).toEqual({
      total: 6_500,
      lines: [
        { kind: 'plan', months: 1, from, amount: 10_000 },
        { kind: 'discount', id: 2, label: 'Afsláttur', amount: -1_000 },
        { kind: 'credit', id: 1, label: 'Inneign', amount: -2_500 },
      ],
    })
  })

  it('leaves out a discount used up and a credit spent', () => {
    const used = percent(50, { paymentsTotal: 2, paymentsUsed: 2 })
    expect(
      chargeAmount({
        monthlyOre: 10_000,
        months: 1,
        from,
        discounts: [used],
        credits: [credit(100, 100)],
      }).lines,
    ).toHaveLength(1)
  })

  it('never goes below 0, and the lines still add up', () => {
    const result = chargeAmount({
      monthlyOre: 10_000,
      months: 1,
      from,
      discounts: [amount(8_000)],
      credits: [credit(5_000), credit(1_000, 0, 2)],
    })
    expect(result.total).toBe(0)
    expect(result.lines.reduce((sum, l) => sum + l.amount, 0)).toBe(0)
    // The first credit covered what was left; the second isn't touched.
    expect(result.lines.filter((l) => l.kind === 'credit')).toEqual([
      { kind: 'credit', id: 1, label: 'Inneign', amount: -2_000 },
    ])
  })
})

describe('afterPaying', () => {
  it('counts one use of a discount and keeps the rest of a credit', () => {
    const discounts = [percent(10, { paymentsTotal: 1 })]
    const credits = [credit(20_000)]
    const { lines } = chargeAmount({ monthlyOre: 10_000, months: 1, from, discounts, credits })

    const after = afterPaying(lines, discounts, credits)

    expect(after.discounts[0]?.paymentsUsed).toBe(1)
    expect(after.credits[0]?.usedOre).toBe(9_000)
    expect(total({ ...after })).toBe(0)
  })
})
