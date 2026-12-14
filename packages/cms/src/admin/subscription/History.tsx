import { useTranslation } from 'react-i18next'

import type { HistoryRow, SubscriptionView } from '../../subscription'
import { day, dkk, isk } from './format'

const tones: Record<HistoryRow['status'], string> = {
  paid: 'bg-green-100 text-green-900',
  failed: 'bg-red-100 text-red-800',
  credit: 'bg-blue-100 text-blue-900',
}

const COLUMNS = ['number', 'date', 'period', 'amount', 'reference', 'statusLabel']

/** Invoices and any payment still unpaid, newest first. */
export function History({ view }: { view: SubscriptionView }) {
  const { t } = useTranslation('vefstjorn')
  const text = (key: string, values: Record<string, string> = {}) =>
    t(`subscription.history.${key}`, values)

  return (
    <section
      aria-labelledby="history-heading"
      className="gap-3 bg-white flex flex-col rounded-card p-tp"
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
        // The table scrolls inside the card on a narrow screen; it takes focus so a
        // keyboard can scroll it too.
        <div
          role="group"
          aria-labelledby="history-heading"
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          tabIndex={0}
          className="overflow-x-auto"
        >
          <table className="text-sm w-full text-left whitespace-nowrap">
            <thead>
              <tr className="text-xs tracking-wider text-neutral-600 uppercase">
                {COLUMNS.map((column) => (
                  <th key={column} scope="col" className="py-2 pr-4 font-medium">
                    {text(column)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {view.history.map((row) => (
                <tr
                  key={row.number ?? `unpaid-${row.periodStart}`}
                  className="border-neutral-200 border-t"
                >
                  <td className="py-2 pr-4">{row.number ?? '–'}</td>
                  <td className="py-2 pr-4">{day(t, row.date, true)}</td>
                  <td className="py-2 pr-4 text-neutral-600">
                    {day(t, row.periodStart, true)} – {day(t, row.periodEnd, true)}
                  </td>
                  <td className="py-2 pr-4">
                    {dkk(row.amount)}
                    {row.iskRate !== null && (
                      <span className="text-xs text-neutral-600 block">
                        ≈ {isk(row.amount, row.iskRate)}
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-4 font-mono text-xs text-neutral-600">
                    {row.reference ?? '–'}
                  </td>
                  <td className="py-2">
                    <span
                      className={`rounded-md px-2 py-0.5 text-xs font-medium ${tones[row.status]}`}
                    >
                      {text(row.status)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
