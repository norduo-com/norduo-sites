import type { ClientPage } from '@norduo/billing/admin'
import { useTranslation } from 'react-i18next'

import { date, dayOf, money, oneFullStop } from '../format'

export function Invoices({ data }: { data: ClientPage }) {
  const { t } = useTranslation()
  return (
    <section className="card">
      <div>
        <h2>{t('invoices.title')}</h2>
        <p className="sub">{oneFullStop(t('invoices.lead', { name: data.row.name }))}</p>
      </div>
      {data.invoices.length ? (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>{t('invoices.number')}</th>
                <th>{t('invoices.date')}</th>
                <th>{t('invoices.period')}</th>
                <th className="num">{t('invoices.amount')}</th>
                <th>{t('invoices.reference')}</th>
              </tr>
            </thead>
            <tbody>
              {data.invoices.map((invoice) => (
                <tr key={invoice.number}>
                  <td>
                    <b>{invoice.number}</b>
                  </td>
                  <td>{date(t, invoice.date)}</td>
                  <td>
                    {invoice.reverses
                      ? t('invoices.creditNote', { number: invoice.reverses })
                      : t('invoices.periodRange', {
                          from: dayOf(t, invoice.periodStart),
                          to: dayOf(t, invoice.periodEnd),
                        })}
                  </td>
                  <td className="num">{money(t, invoice.amount)}</td>
                  <td>
                    <code>{invoice.reference ?? '—'}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="sub">{t('invoices.none')}</p>
      )}
    </section>
  )
}
