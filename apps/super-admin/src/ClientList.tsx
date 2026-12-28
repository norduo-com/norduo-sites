import { CLIENT_STATUSES, type ClientRow } from '@norduo/billing/admin'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { money } from './format'
import {
  isPageSize,
  listClients,
  PAGE_SIZES,
  pageOf,
  type Sort,
  type SortKey,
  type StatusFilter,
  storedPageSize,
  storePageSize,
} from './list'
import { StatusPill } from './ui'

const isStatusFilter = (value: string): value is StatusFilter =>
  ['all', 'attention', ...CLIENT_STATUSES].includes(value)

export function ClientList({
  clients,
  attention,
}: {
  clients: ClientRow[]
  attention: ReadonlySet<number>
}) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<StatusFilter>('all')
  const [sort, setSort] = useState<Sort>({ key: 'name', direction: 1 })
  const [size, setSize] = useState(storedPageSize)
  const [page, setPage] = useState(0)

  const found = listClients(clients, { query, status, attention, sort })
  const shown = pageOf(found, size, page)

  const heading = (key: SortKey, label: string) => (
    <th aria-sort={sort.key === key ? (sort.direction > 0 ? 'ascending' : 'descending') : 'none'}>
      <button
        type="button"
        onClick={() => {
          setSort({ key, direction: sort.key === key && sort.direction > 0 ? -1 : 1 })
          setPage(0)
        }}
      >
        {label}
        {sort.key === key && <span aria-hidden="true">{sort.direction > 0 ? ' ↑' : ' ↓'}</span>}
      </button>
    </th>
  )

  return (
    <section className="card">
      <h2>{t('clients.title')}</h2>
      <div className="row">
        <label className="fld flex-[1_1_240px]">
          {t('clients.search')}
          <input
            className="inp"
            type="search"
            placeholder={t('clients.searchHint')}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setPage(0)
            }}
          />
        </label>
        <label className="fld flex-[0_1_220px]">
          {t('clients.status')}
          <select
            className="inp"
            value={status}
            onChange={(event) => {
              if (isStatusFilter(event.target.value)) setStatus(event.target.value)
              setPage(0)
            }}
          >
            <option value="all">{t('clients.all')}</option>
            <option value="attention">{t('clients.needsAttention')}</option>
            {CLIENT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(s === 'failed' ? 'status.failedFilter' : `status.${s}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {found.length === 0 ? (
        <p className="sub py-6" role="status">
          {query ? t('clients.noMatchFor', { query }) : t('clients.noMatch')}{' '}
          <button
            type="button"
            className="lnk"
            onClick={() => {
              setQuery('')
              setStatus('all')
              setPage(0)
            }}
          >
            {t('clients.clear')}
          </button>
        </p>
      ) : (
        <>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  {heading('name', t('clients.client'))}
                  {heading('planMonths', t('clients.cycle'))}
                  {heading('perMonthOre', t('clients.perMonth'))}
                  <th>{t('clients.status')}</th>
                </tr>
              </thead>
              <tbody>
                {shown.rows.map((client) => (
                  <tr key={client.id}>
                    <td>
                      <Link className="lnk" to={`/vidskiptavinir/${String(client.id)}`}>
                        {client.name}
                      </Link>
                      <small>{client.site}</small>
                    </td>
                    <td>{t(`cycle.${String(client.planMonths)}`)}</td>
                    <td>{client.perMonthOre === null ? '—' : money(t, client.perMonthOre)}</td>
                    <td>
                      <StatusPill row={client} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pager">
            <span>{t('pager.range', { from: shown.from, to: shown.to, total: found.length })}</span>
            <span className="row center">
              <label className="page-size">
                {t('pager.size')}
                <select
                  className="inp"
                  value={size}
                  onChange={(event) => {
                    if (!isPageSize(event.target.value)) return
                    storePageSize(event.target.value)
                    setSize(event.target.value)
                    setPage(0)
                  }}
                >
                  {PAGE_SIZES.map((s) => (
                    <option key={s} value={s}>
                      {s === 'all' ? t('pager.all') : s}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="btn sec sm"
                disabled={shown.page === 0}
                onClick={() => {
                  setPage(shown.page - 1)
                }}
              >
                {t('pager.previous')}
              </button>
              <button
                type="button"
                className="btn sec sm"
                disabled={shown.page >= shown.pages - 1}
                onClick={() => {
                  setPage(shown.page + 1)
                }}
              >
                {t('pager.next')}
              </button>
            </span>
          </div>
        </>
      )}
    </section>
  )
}
