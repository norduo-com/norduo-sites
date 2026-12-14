import type { AmountLine, PlanMonths } from '@norduo/cms/subscription'

/*
 * What a payment comes to: base × months × (1 − plan discount) − discounts − credits, never
 * below 0. Everything is in øre; only the two percentages round, each to the nearest øre.
 */

export const PLAN_MONTHS: readonly PlanMonths[] = [1, 6, 12]

export const PLAN_DISCOUNT_PERCENT: Record<PlanMonths, number> = { 1: 0, 6: 5, 12: 10 }

export interface Discount {
  id: number
  label: string
  kind: 'percent' | 'amount'
  /** Percent, or øre. */
  value: number
  /** null: no end. */
  paymentsTotal: number | null
  paymentsUsed: number
}

export interface Credit {
  id: number
  label: string
  amountOre: number
  usedOre: number
}

export const planAmount = (monthlyOre: number, months: PlanMonths) =>
  Math.round((monthlyOre * months * (100 - PLAN_DISCOUNT_PERCENT[months])) / 100)

export const isActive = (d: Discount) =>
  d.paymentsTotal === null || d.paymentsUsed < d.paymentsTotal

/**
 * The lines of one payment and their total. A percentage is of the plan amount. Discounts come
 * off before credits, and each line takes at most what is left, so the lines add up to the
 * total and unused credit stays for a later payment.
 */
export function chargeAmount({
  monthlyOre,
  months,
  from,
  discounts = [],
  credits = [],
}: {
  monthlyOre: number
  months: PlanMonths
  /** First day of the period paid for. */
  from: string
  discounts?: readonly Discount[]
  credits?: readonly Credit[]
}): { lines: AmountLine[]; total: number } {
  const plan = planAmount(monthlyOre, months)
  const lines: AmountLine[] = [{ kind: 'plan', months, from, amount: plan }]
  let left = plan

  const take = (kind: 'discount' | 'credit', id: number, label: string, wanted: number) => {
    const amount = Math.min(left, Math.max(0, wanted))
    if (amount === 0) return
    left -= amount
    lines.push({ kind, id, label, amount: -amount })
  }

  for (const d of discounts.filter(isActive)) {
    const off = d.kind === 'percent' ? Math.round((plan * d.value) / 100) : d.value
    take('discount', d.id, d.label, off)
  }
  for (const c of credits) take('credit', c.id, c.label, c.amountOre - c.usedOre)

  return { lines, total: left }
}

/**
 * The discounts and credits as they stand once `lines` are paid: each discount used one more
 * time, each credit by what it covered.
 */
export function afterPaying(
  lines: readonly AmountLine[],
  discounts: readonly Discount[],
  credits: readonly Credit[],
): { discounts: Discount[]; credits: Credit[] } {
  const paid = (kind: 'discount' | 'credit', id: number) =>
    lines.find((l) => l.kind === kind && l.id === id)
  return {
    discounts: discounts.map((d) =>
      paid('discount', d.id) ? { ...d, paymentsUsed: d.paymentsUsed + 1 } : d,
    ),
    credits: credits.map((c) => {
      const line = paid('credit', c.id)
      return line ? { ...c, usedOre: c.usedOre - line.amount } : c
    }),
  }
}
