import { useTranslation } from 'react-i18next'

import type { HistoryRow, SubscriptionView } from '../../subscription'
import { day, dkk, isk, monthsBetween } from './format'

const tones: Record<HistoryRow['status'], string> = {
  paid: 'vs-badge-ok',
  failed: 'vs-badge-danger',
  credit: 'vs-badge-info',
  pending: 'vs-badge-info',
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
        <span className="text-xs text-vs-muted block whitespace-nowrap">
          ≈ {isk(row.amount, row.iskRate)}
        </span>
      )}
    </>
  )

  const status = (row: HistoryRow) => (
    <span className={`vs-badge ${tones[row.status]}`}>{text(row.status)}</span>
  )

  return (
    <section aria-labelledby="history-heading" className="vs-card @container">
      <div>
        <h2 id="history-heading">{text('title')}</h2>
        <p className="text-sm text-vs-muted">{text('contact', { email: view.billingEmail })}</p>
      </div>
      {view.history.length === 0 ? (
        <p className="text-vs-muted">{text('empty')}</p>
      ) : (
        <>
          <table className="vs-history @lg:table hidden">
            <thead>
              <tr>
                {COLUMNS.map((column) => (
                  <th key={column} scope="col">
                    {text(column)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.history.map((row) => (
                <tr key={keyOf(row)}>
                  <td className="whitespace-nowrap">{row.number ?? '–'}</td>
                  <td className="whitespace-nowrap">{day(t, row.date, true)}</td>
                  <td className="text-vs-muted">{period(row)}</td>
                  <td>{amount(row)}</td>
                  <td className="font-mono text-vs-muted">
                    {/* A provider's order id is long; it wraps so the status stays in view. */}
                    <span className="min-w-20 text-xs block break-all">{row.reference ?? '–'}</span>
                  </td>
                  <td>{status(row)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul aria-labelledby="history-heading" className="text-sm @lg:hidden flex flex-col">
            {view.history.map((row) => (
              <li key={keyOf(row)} className="gap-1 border-vs-line py-3 flex flex-col border-t">
                <div className="gap-3 flex items-start justify-between">
                  <div className="font-medium">{amount(row)}</div>
                  {status(row)}
                </div>
                <p>
                  {day(t, row.date, true)} · {period(row)}
                </p>
                <p className="font-mono text-xs text-vs-muted break-all">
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
