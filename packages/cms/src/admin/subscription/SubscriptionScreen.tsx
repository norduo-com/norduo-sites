import { useEffect, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'

import {
  type CardReturn,
  isCardReturn,
  type RetryResult,
  type SubscriptionView,
} from '../../subscription'
import { type AdminApi, ApiError } from '../api'
import { Icon } from '../Icon'
import { Loading } from '../Loading'
import { PageHead } from '../PageHead'
import { Cards } from './Cards'
import { DevStates } from './DevStates'
import { dkk } from './format'
import { History } from './History'
import { NextPayment } from './NextPayment'
import { Perks } from './Perks'
import { Plans } from './Plans'
import { Steps } from './Steps'

/**
 * Whether the menu shows Áskrift (the site has it, billing is connected and the signed-in user
 * is an administrator) and whether it needs them. Asking also tells billing the user was seen,
 * so it runs once; after that the screen says what it saw last, with `setAttention`.
 */
export function useSubscriptionAccess(api: AdminApi) {
  const [session, setSession] = useState({ subscription: false, attention: false })
  const [screen, setAttention] = useState<boolean | null>(null)
  useEffect(() => {
    api.session().then(setSession, () => {
      // Expected when the session can't be read: the menu just has no Áskrift, and the
      // screen the user opens says what is wrong.
    })
  }, [api])
  const allowed = session.subscription
  return { allowed, attention: allowed && (screen ?? session.attention), setAttention }
}

const NOTICE_TONES: Record<CardReturn, 'ok' | 'info' | 'warn'> = {
  saved: 'ok',
  backup: 'ok',
  paid: 'ok',
  owed: 'info',
  owedLocked: 'warn',
  unpaid: 'warn',
  pending: 'info',
}

/** What the address said when the page loaded; `undefined` until it has been read. */
let returned: CardReturn | null | undefined

/** Reads `?card=` once per page load and takes it out of the address. */
function takeCardReturn(): CardReturn | null {
  if (returned !== undefined) return returned
  const url = new URL(window.location.href)
  const value = url.searchParams.get('card')
  returned = value !== null && isCardReturn(value) ? value : null
  if (value !== null) {
    url.searchParams.delete('card')
    window.history.replaceState(window.history.state, '', url)
  }
  return returned
}

const noSubscription = () => () => undefined
const noReturn = () => null

/**
 * What the card page said on the way back (`?card=`). Taken out of the address, so reloading
 * the screen doesn't say it again. The server has no address to read, so it renders nothing.
 */
function useCardReturn(): CardReturn | null {
  return useSyncExternalStore(noSubscription, takeCardReturn, noReturn)
}

/** Áskrift: the plan, the next payment, cards and invoices, as billing has them. */
export function SubscriptionScreen({
  api,
  onAttention,
}: {
  api: AdminApi
  /** Whether what is on screen needs the client, for the menu's dot. */
  onAttention: (attention: boolean) => void
}) {
  const { t } = useTranslation('vefstjorn')
  const [view, setView] = useState<SubscriptionView | null>(null)
  const [error, setError] = useState<'forbidden' | 'none' | 'failed' | null>(null)
  // Bumped to load the screen again: the local state picker has changed the data under it.
  const [version, setVersion] = useState(0)
  // What the last "Reyna greiðslu aftur" did; it takes over from what the card page said.
  const [retried, setRetried] = useState<RetryResult | null>(null)
  const cardReturn = useCardReturn()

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

  const attention = view?.attention
  useEffect(() => {
    if (attention !== undefined) onAttention(attention)
  }, [attention, onAttention])

  const reload = async (result: RetryResult) => {
    try {
      setView(await api.subscription())
      setError(null)
    } catch {
      setError('failed')
    }
    setRetried(result)
  }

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
          {retried === 'paid' && (
            <p role="status" className="vs-banner vs-banner-ok">
              <Icon name="check" />
              <span>{t('subscription.retryPaid')}</span>
            </p>
          )}
          {cardReturn && !retried && (
            <p role="status" className={`vs-banner vs-banner-${NOTICE_TONES[cardReturn]}`}>
              <Icon name={NOTICE_TONES[cardReturn] === 'ok' ? 'check' : 'info'} />
              <span>
                {t(`subscription.cardReturn.${cardReturn}`, {
                  amount: view.payment ? dkk(view.payment.total) : '',
                })}
              </span>
            </p>
          )}
          <NextPayment view={view} />
          {view.dunning && !view.pending && <Steps view={view} steps={view.dunning} />}
          <div className="@4xl:grid-cols-[minmax(0,1fr)_340px] grid items-start gap-grid">
            <div className="min-w-0 flex flex-col gap-grid">
              <Plans view={view} />
              <Perks view={view} />
              <History view={view} />
            </div>
            <Cards view={view} api={api} onRetried={reload} />
          </div>
        </>
      )}
    </div>
  )
}
