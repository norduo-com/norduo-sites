import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { SubscriptionView } from '../../subscription'
import { type AdminApi, ApiError } from '../api'
import { Cards } from './Cards'
import { History } from './History'
import { NextPayment } from './NextPayment'
import { Perks } from './Perks'
import { Plans } from './Plans'
import { Steps } from './Steps'

/**
 * Whether the menu shows Áskrift: the site has it, billing is connected and the signed-in user
 * is an administrator. Asking also tells billing the user was seen, so it runs once.
 */
export function useSubscriptionAccess(api: AdminApi): boolean {
  const [allowed, setAllowed] = useState(false)
  useEffect(() => {
    api.session().then(
      (session) => {
        setAllowed(session.subscription)
      },
      () => {
        // Expected when the session can't be read: the menu just has no Áskrift, and the
        // screen the user opens says what is wrong.
      },
    )
  }, [api])
  return allowed
}

/** Áskrift: the plan, the next payment, cards and invoices, as billing has them. Read only. */
export function SubscriptionScreen({ api }: { api: AdminApi }) {
  const { t } = useTranslation('vefstjorn')
  const [view, setView] = useState<SubscriptionView | null>(null)
  const [error, setError] = useState<'forbidden' | 'none' | 'failed' | null>(null)

  useEffect(() => {
    let live = true
    api.subscription().then(
      (data) => {
        if (live) setView(data)
      },
      (err: unknown) => {
        const status = err instanceof ApiError ? err.status : 0
        if (live) setError(status === 403 ? 'forbidden' : status === 404 ? 'none' : 'failed')
      },
    )
    return () => {
      live = false
    }
  }, [api])

  return (
    <div className="max-w-6xl @container flex flex-col gap-grid">
      <header>
        <h1 className="text-3xl">{t('subscription.title')}</h1>
        <p className="mt-1 text-neutral-600">{t('subscription.intro')}</p>
      </header>

      {error && (
        <p role="alert">
          {error === 'failed' ? t('errors.loadFailed') : t(`subscription.${error}`)}
        </p>
      )}
      {!view && !error && <p>{t('list.loading')}</p>}

      {view && (
        <>
          <NextPayment view={view} />
          {view.dunning && <Steps view={view} steps={view.dunning} />}
          <div className="@4xl:grid-cols-[minmax(0,1fr)_340px] grid items-start gap-grid">
            <div className="min-w-0 flex flex-col gap-grid">
              <Plans view={view} />
              <Perks view={view} />
              <History view={view} />
            </div>
            <Cards view={view} />
          </div>
        </>
      )}
    </div>
  )
}
