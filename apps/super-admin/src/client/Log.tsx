import type { LogEntry, LogPage } from '@norduo/billing/admin'
import type { TFunction } from 'i18next'
import { useContext, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ExpiredContext, getJson, SignInExpired } from '../api'
import { dayOf, money } from '../format'

/** An entry as a sentence; an action this app doesn't know yet shows as it is stored. */
function sentence(t: TFunction, { action, detail }: LogEntry): string {
  const text = (value: unknown) => (typeof value === 'string' ? value : '')
  const role = text(detail?.role)
  return t(`log.${action}`, {
    defaultValue: action,
    label: text(detail?.label),
    email: text(detail?.email),
    role: role === 'admin' || role === 'editor' ? t(`users.${role}`) : role,
    amount: typeof detail?.amount === 'number' ? money(t, detail.amount) : '',
  })
}

export function Log({ clientId, first }: { clientId: number; first: LogPage }) {
  const { t } = useTranslation()
  const expire = useContext(ExpiredContext)
  const [entries, setEntries] = useState(first.entries)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function older() {
    const before = entries.at(-1)?.id
    if (before === undefined) return
    setBusy(true)
    setFailed(false)
    try {
      const page = await getJson<LogPage>(
        `clients/${String(clientId)}/log?before=${String(before)}`,
      )
      setEntries((shown) => [...shown, ...page.entries])
    } catch (error) {
      if (error instanceof SignInExpired) expire()
      else {
        console.warn('log', error instanceof Error ? error.message : 'Error')
        setFailed(true)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card">
      <h2>{t('log.title')}</h2>
      {entries.length ? (
        <ul className="log">
          {entries.map((entry) => (
            <li key={entry.id}>
              <small>{dayOf(t, entry.at)}</small>
              <span>{sentence(t, entry)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sub">{t('log.none')}</p>
      )}
      {failed && (
        <p className="alert" role="alert">
          {t('log.failed')}
        </p>
      )}
      {entries.length < first.total && (
        <div className="row center">
          <button type="button" className="btn sec sm" disabled={busy} onClick={() => void older()}>
            {t('log.older')}
          </button>
          <span className="sub">
            {t('log.shown', { shown: entries.length, total: first.total })}
          </span>
        </div>
      )}
    </section>
  )
}
