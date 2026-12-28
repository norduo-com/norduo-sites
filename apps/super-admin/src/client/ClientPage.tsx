import type { ClientPage as Data } from '@norduo/billing/admin'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, NavLink, useParams } from 'react-router'

import { useLoad } from '../api'
import { Failed, Loading, Problem, StatusPill } from '../ui'
import { facts, Tiles } from './headline'
import { Invoices } from './Invoices'
import { Log } from './Log'
import { Subscription } from './Subscription'
import { Users } from './Users'

export function ClientPage() {
  const { id = '', tab } = useParams()
  // A new client starts from nothing: no open tab state or older log entries carried over.
  return <Client key={id} id={id} tab={tab} />
}

function Client({ id, tab }: { id: string; tab: string | undefined }) {
  const { t } = useTranslation()
  const { load, retry, refresh } = useLoad<Data>(`clients/${encodeURIComponent(id)}`)

  if (load.state === 'loading') return <Loading />
  if (load.state === 'error') return <Failed onRetry={retry} />
  if (load.state === 'expired') return null
  if (load.state === 'missing') {
    return (
      <Problem title={t('unknown.title')} text={t('unknown.text')}>
        <Link className="btn" to="/">
          {t('unknown.back')}
        </Link>
      </Problem>
    )
  }
  return <Page data={load.data} tab={tab} refresh={refresh} />
}

function Page({
  data,
  tab,
  refresh,
}: {
  data: Data
  tab: string | undefined
  refresh: () => Promise<void>
}) {
  const { t } = useTranslation()
  const { row } = data
  const root = `/vidskiptavinir/${String(row.id)}`

  useEffect(() => {
    document.title = t('documentTitle', { page: row.name })
  }, [t, row.name])

  const tabs = [
    { path: undefined, label: t('client.tabs.subscription') },
    { path: 'notendur', label: t('client.tabs.users', { n: data.users.length }) },
    { path: 'reikningar', label: t('client.tabs.invoices', { n: data.invoices.length }) },
    { path: 'saga', label: t('client.tabs.log') },
  ]
  if (!tabs.some((known) => known.path === tab)) return <Navigate to={root} replace />

  return (
    <>
      <Link className="lnk self-start" to="/">
        {t('client.back')}
      </Link>
      <div>
        <div className="row center">
          <h1>{row.name}</h1>
          <StatusPill row={row} />
        </div>
        <p className="lead">{facts(t, data)}</p>
      </div>
      <Tiles data={data} />
      <nav className="subtabs" aria-label={t('client.tabs.label')}>
        {tabs.map(({ path, label }) => (
          <NavLink key={label} to={path ? `${root}/${path}` : root} end>
            {label}
          </NavLink>
        ))}
      </nav>
      {tab === 'notendur' ? (
        <Users data={data} refresh={refresh} />
      ) : tab === 'reikningar' ? (
        <Invoices data={data} />
      ) : tab === 'saga' ? (
        <Log clientId={row.id} first={data.log} />
      ) : (
        <Subscription data={data} />
      )}
    </>
  )
}
