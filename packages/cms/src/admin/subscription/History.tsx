import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { HistoryRow, SubscriptionView } from '../../subscription'
import type { AdminApi } from '../api'
import { Icon } from '../Icon'
import { Spinner } from '../Spinner'
import { day, dkk, isk, monthsBetween } from './format'

const tones: Record<HistoryRow['status'], string> = {
  paid: 'vs-badge-ok',
  failed: 'vs-badge-danger',
  credit: 'vs-badge-info',
  pending: 'vs-badge-info',
}

const COLUMNS = ['number', 'date', 'period', 'amount', 'reference', 'statusLabel', 'receipt']

/** How many rows are shown at first, and added by "show older". */
const PAGE = 12

const keyOf = (row: HistoryRow) => row.number ?? `unpaid-${row.periodStart}`

/** The invoice number of a row that has a PDF: an unpaid row or a credit note has none. */
const pdfOf = (row: HistoryRow) => (row.status === 'paid' ? row.number : null)

/** What is being fetched: an invoice's number, or all of them. */
const ZIP = 'zip'

/** Hands a fetched file to the browser to save. */
function save({ name, blob }: { name: string; blob: Blob }) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  // The browser may still be reading it when `click` returns.
  setTimeout(() => {
    URL.revokeObjectURL(url)
  }, 60_000)
}

/**
 * The invoice the address asks for (`?invoice=`, the receipt email's button), taken out of the
 * address so that reloading the screen doesn't fetch it again.
 */
function takeAskedInvoice(): string | null {
  const url = new URL(window.location.href)
  const number = url.searchParams.get('invoice')
  if (number === null) return null
  url.searchParams.delete('invoice')
  window.history.replaceState(window.history.state, '', url)
  return number
}

/** Fetches one PDF or the ZIP, one at a time, and says which and whether it failed. */
function useDownload(api: AdminApi) {
  const [busy, setBusy] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const download = useCallback(
    (which: string) => {
      setBusy(which)
      setFailed(false)
      void (which === ZIP ? api.invoiceZip() : api.invoicePdf(which))
        .then(save, () => {
          setFailed(true)
        })
        .finally(() => {
          setBusy(null)
        })
    },
    [api],
  )
  return { busy, failed, download }
}

/**
 * Invoices and any payment still unpaid, newest first, each invoice with its PDF and all of them
 * as a ZIP. A table where the card has room for it, stacked rows where it doesn't, so nothing
 * hides behind a sideways scroll.
 */
export function History({ view, api }: { view: SubscriptionView; api: AdminApi }) {
  const { t } = useTranslation('vefstjorn')
  const [shown, setShown] = useState(PAGE)
  const { busy, failed, download } = useDownload(api)
  const text = (key: string, values: Record<string, string> = {}) =>
    t(`subscription.history.${key}`, values)

  useEffect(() => {
    const asked = takeAskedInvoice()
    if (asked !== null && view.history.some((row) => pdfOf(row) === asked)) download(asked)
  }, [view, download])

  const rows = view.history.slice(0, shown)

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

  const pdf = (row: HistoryRow) => {
    const number = pdfOf(row)
    if (number === null) return null
    return (
      <button
        type="button"
        className="vs-link"
        aria-label={text('pdfLabel', { number })}
        aria-busy={busy === number}
        disabled={busy !== null}
        onClick={() => {
          download(number)
        }}
      >
        {busy === number ? <Spinner /> : <Icon name="receipt" size={14} />}
        {text('pdf')}
      </button>
    )
  }

  return (
    <section aria-labelledby="history-heading" className="vs-card @container">
      <div className="gap-3 flex flex-wrap items-start justify-between">
        <div>
          <h2 id="history-heading">{text('title')}</h2>
          <p className="text-sm text-vs-muted">{text('contact', { email: view.billingEmail })}</p>
        </div>
        {view.history.some((row) => pdfOf(row) !== null) && (
          <button
            type="button"
            className="vs-btn vs-btn-sec"
            disabled={busy !== null}
            onClick={() => {
              download(ZIP)
            }}
          >
            {busy === ZIP ? <Spinner /> : <Icon name="download" size={18} />}
            {text(busy === ZIP ? 'zipping' : 'zip')}
          </button>
        )}
      </div>
      {failed && (
        <p role="alert" className="vs-error">
          {text('downloadFailed')}
        </p>
      )}
      {view.history.length === 0 ? (
        <p className="text-vs-muted">{text('empty')}</p>
      ) : (
        <>
          <table className="vs-history @xl:table hidden">
            <thead>
              <tr>
                {COLUMNS.map((column) => (
                  <th key={column} scope="col" className={column === 'receipt' ? 'text-right' : ''}>
                    {text(column)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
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
                  <td className="text-right">{pdf(row)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul aria-labelledby="history-heading" className="text-sm @xl:hidden flex flex-col">
            {rows.map((row) => (
              <li key={keyOf(row)} className="gap-1 border-vs-line py-3 flex flex-col border-t">
                <div className="gap-3 flex items-start justify-between">
                  <div className="font-medium">{amount(row)}</div>
                  {status(row)}
                </div>
                <p>
                  {day(t, row.date, true)} · {period(row)}
                </p>
                <div className="gap-3 flex items-center justify-between">
                  <p className="min-w-0 font-mono text-xs text-vs-muted break-all">
                    {[row.number, row.reference].filter(Boolean).join(' · ')}
                  </p>
                  {pdf(row)}
                </div>
              </li>
            ))}
          </ul>
          {rows.length < view.history.length && (
            <>
              <button
                type="button"
                className="vs-btn vs-btn-sec self-start"
                onClick={() => {
                  setShown(shown + PAGE)
                }}
              >
                {text('more')}
              </button>
              <p className="vs-help">
                {text('shown', {
                  shown: String(rows.length),
                  total: String(view.history.length),
                })}
              </p>
            </>
          )}
        </>
      )}
    </section>
  )
}
