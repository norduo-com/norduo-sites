import { useTranslation } from 'react-i18next'

import type { HistoryRow, SubscriptionView } from '../../subscription'
import { day, dkk, isk, monthsBetween } from './format'

const tones: Record<HistoryRow['status'], string> = {
  paid: 'bg-green-100 text-green-900',
  failed: 'bg-red-100 text-red-800',
  credit: 'bg-blue-100 text-blue-900',
}

const COLUMNS = ['number', 'date', 'period', 'amount', 'reference', 'statusLabel']

const keyOf = (row: HistoryRow) => row.number ?? `unpaid-${row.periodStart}`

/**
 * Invoices and any payment still unpaid, newest first. A table where the card has room for it,
 * stacked rows where it doesn't, so nothing hides behind a sideways scroll.
 */
export function History({ view }: { view: SubscriptionView }) {
  const { t } = useTranslation('vefstjorn')
  const text = (key: string, values: Record<string, string> = {}) =>
    t(`subscription.history.${key}`, values)

  /** The plan the row paid for, or its dates when it matches none. */
  const period = (row: HistoryRow) => {
    if (row.status === 'credit') return text('creditNote')
    const months = monthsBetween(row.periodStart, row.periodEnd)
    return [1, 6, 12].includes(months)
      ? t(`subscription.plans.name.${String(months)}`)
      : `${day(t, row.periodStart, true)} – ${day(t, row.periodEnd, true)}`
  }

  const amount = (row: HistoryRow) => (
    <>
      <span className="block whitespace-nowrap">{dkk(row.amount)}</span>
      {row.iskRate !== null && (
        <span className="text-xs text-neutral-600 block whitespace-nowrap">
          ≈ {isk(row.amount, row.iskRate)}
        </span>
      )}
    </>
  )

  const status = (row: HistoryRow) => (
    <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${tones[row.status]}`}>
      {text(row.status)}
    </span>
  )

  return (
    <section
      aria-labelledby="history-heading"
      className="gap-3 bg-white @container flex flex-col rounded-card p-tp"
    >
      <div>
        <h2 id="history-heading" className="text-xl">
          {text('title')}
        </h2>
        <p className="text-sm text-neutral-600">{text('contact', { email: view.billingEmail })}</p>
      </div>
      {view.history.length === 0 ? (
        <p className="text-neutral-600">{text('empty')}</p>
      ) : (
        <>
          <table className="text-sm @lg:table hidden w-full text-left">
            <thead>
              <tr className="text-xs tracking-wider text-neutral-600 uppercase">
                {COLUMNS.map((column) => (
                  <th key={column} scope="col" className="py-2 pr-2 font-medium last:pr-0">
                    {text(column)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.history.map((row) => (
                <tr key={keyOf(row)} className="border-neutral-200 border-t">
                  <td className="py-2 pr-2 whitespace-nowrap">{row.number ?? '–'}</td>
                  <td className="py-2 pr-2 whitespace-nowrap">{day(t, row.date, true)}</td>
                  <td className="py-2 pr-2">{period(row)}</td>
                  <td className="py-2 pr-2">{amount(row)}</td>
                  <td className="py-2 pr-2 font-mono text-xs text-neutral-600">
                    {/* A provider's order id is long; it wraps so the status stays in view. */}
                    <span className="min-w-20 block break-all">{row.reference ?? '–'}</span>
                  </td>
                  <td className="py-2">{status(row)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul aria-labelledby="history-heading" className="text-sm @lg:hidden flex flex-col">
            {view.history.map((row) => (
              <li key={keyOf(row)} className="gap-1 border-neutral-200 py-3 flex flex-col border-t">
                <div className="gap-3 flex items-start justify-between">
                  <div className="font-medium">{amount(row)}</div>
                  {status(row)}
                </div>
                <p>
                  {day(t, row.date, true)} · {period(row)}
                </p>
                <p className="font-mono text-xs text-neutral-600 break-all">
                  {[row.number, row.reference].filter(Boolean).join(' · ')}
                </p>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
