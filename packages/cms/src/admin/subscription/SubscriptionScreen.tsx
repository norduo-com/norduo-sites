import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { SubscriptionView } from '../../subscription'
import { type AdminApi, ApiError } from '../api'
import { Loading } from '../Loading'
import { PageHead } from '../PageHead'
import { Cards } from './Cards'
import { DevStates } from './DevStates'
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
  // Bumped to load the screen again: the local state picker has changed the data under it.
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let live = true
    api.subscription().then(
      (data) => {
        if (!live) return
        setError(null)
        setView(data)
      },
      (err: unknown) => {
        const status = err instanceof ApiError ? err.status : 0
        if (live) setError(status === 403 ? 'forbidden' : status === 404 ? 'none' : 'failed')
      },
    )
    return () => {
      live = false
    }
  }, [api, version])

  return (
    <div className="max-w-6xl @container flex flex-col gap-grid">
      <PageHead heading={t('subscription.title')} sub={t('subscription.intro')} />

      {/* A build replaces the flag with `false`, so none of this ships. */}
      {import.meta.env.DEV && (
        <DevStates
          onSeeded={() => {
            setVersion((v) => v + 1)
          }}
        />
      )}

      {error && (
        <p role="alert">
          {error === 'failed' ? t('errors.loadFailed') : t(`subscription.${error}`)}
        </p>
      )}
      {!view && !error && <Loading />}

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
