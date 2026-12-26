import { useTranslation } from 'react-i18next'

import type { SubscriptionDiscount, SubscriptionView } from '../../subscription'
import { Icon } from '../Icon'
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
        tagTone: done ? '' : 'vs-badge-ok',
        icon: 'tag' as const,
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
        tagTone: !c.used && next ? 'vs-badge-info' : '',
        icon: 'gift' as const,
      }
    }),
  ]

  return (
    <section aria-labelledby="perks-heading" className="vs-card">
      <div>
        <h2 id="perks-heading">{text('title')}</h2>
        <p className="text-sm text-vs-muted">{text('intro')}</p>
      </div>
      <ul className="gap-3 flex flex-col">
        {rows.map((row) => (
          <li key={row.key} className="vs-perk">
            <span
              className={`vs-perk-tile ${row.icon === 'gift' ? 'vs-perk-tile-info' : ''}`.trim()}
            >
              <Icon name={row.icon} />
            </span>
            <span className="min-w-0 flex flex-1 flex-col">
              <span className="font-medium">{row.title}</span>
              <span className="text-sm text-vs-muted">{row.note}</span>
            </span>
            <span className="gap-1 flex flex-col items-end">
              <span className="text-lg font-medium whitespace-nowrap">{row.amount}</span>
              <span className={`vs-badge ${row.tagTone}`.trim()}>{row.tag}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
