import { useTranslation } from 'react-i18next'

import type { SubscriptionDiscount, SubscriptionView } from '../../subscription'
import { dkk } from './format'

/** Discounts and credits from Norduo; nothing when there are none. */
export function Perks({ view }: { view: SubscriptionView }) {
  const { t } = useTranslation('vefstjorn')
  const text = (key: string, values: Record<string, string | number> = {}) =>
    t(`subscription.perks.${key}`, values)
  const { discounts, credits } = view
  if (discounts.length === 0 && credits.length === 0) return null

  const terms = (d: SubscriptionDiscount) => {
    const off =
      d.kind === 'percent'
        ? text('percent', { value: d.value })
        : text('amount', { amount: dkk(d.value) })
    const length =
      d.paymentsTotal === null
        ? text('forever')
        : text('payments', { total: d.paymentsTotal, used: d.paymentsUsed })
    return `${off} · ${length}`
  }

  const rows = [
    ...discounts.map((d) => {
      const done = d.paymentsTotal !== null && d.paymentsUsed >= d.paymentsTotal
      return {
        key: `discount-${String(d.id)}`,
        title: d.label,
        note: terms(d),
        amount: d.kind === 'percent' ? `−${String(d.value)}%` : dkk(-d.value),
        tag: text(done ? 'done' : 'active'),
      }
    }),
    ...credits.map((c) => {
      // Unused is not the same as due next: nothing may be scheduled, or another goes first.
      const next = view.payment?.lines.some((l) => l.kind === 'credit' && l.id === c.id)
      return {
        key: `credit-${String(c.id)}`,
        title: text('credit'),
        note: c.label,
        amount: dkk(-c.amount),
        tag: text(c.used ? 'creditUsed' : next ? 'creditNext' : 'creditUnused'),
      }
    }),
  ]

  return (
    <section
      aria-labelledby="perks-heading"
      className="gap-3 bg-white flex flex-col rounded-card p-tp"
    >
      <div>
        <h2 id="perks-heading" className="text-xl">
          {text('title')}
        </h2>
        <p className="text-sm text-neutral-600">{text('intro')}</p>
      </div>
      <ul className="gap-2 flex flex-col">
        {rows.map((row) => (
          <li
            key={row.key}
            className="gap-3 bg-neutral-50 flex items-center justify-between rounded-img p-cp"
          >
            <span className="min-w-0 flex flex-col">
              <span className="font-medium">{row.title}</span>
              <span className="text-sm text-neutral-600">{row.note}</span>
            </span>
            <span className="gap-1 flex flex-col items-end">
              <span className="whitespace-nowrap">{row.amount}</span>
              <span className="rounded-md bg-neutral-200 px-2 py-0.5 text-xs">{row.tag}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
