import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { RetryResult, SubscriptionView } from '../../subscription'
import type { AdminApi } from '../api'
import { Icon } from '../Icon'
import { Spinner } from '../Spinner'
import { day, expiry } from './format'

/** What is said under the button; a paid or pending retry is told by the screen itself. */
const refusals: Partial<Record<RetryResult, string>> = {
  declined: 'declined',
  unavailable: 'retryFailed',
  tooMany: 'retryLimit',
}

/**
 * The cards on file, main one first, the consent behind them, and a way to add one. While a
 * payment is owed, also the button that charges it again.
 */
export function Cards({
  view,
  api,
  onRetried,
}: {
  view: SubscriptionView
  api: AdminApi
  /** A retry has run; resolves once the screen shows what came of it. */
  onRetried: (result: RetryResult) => Promise<void>
}) {
  const { t } = useTranslation('vefstjorn')
  const [opening, setOpening] = useState(false)
  const [failed, setFailed] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [outcome, setOutcome] = useState<RetryResult | null>(null)
  // Not for a locked site: paying there has to open it again too, which is its own step.
  const owing = view.dunning !== null && view.state !== 'locked' && view.cards.length > 0

  const retry = async () => {
    setRetrying(true)
    setOutcome(null)
    // A lost answer may still have charged the card, so the screen is loaded again either way.
    const result = await api.retryPayment().then(
      (answer) => answer.result,
      () => 'unavailable' as const,
    )
    await onRetried(result)
    setOutcome(result)
    setRetrying(false)
  }

  /** Asks billing for a link and goes to the card page, which comes back to this screen. */
  const add = () => {
    setOpening(true)
    setFailed(false)
    // The way back is this screen, without anything the last visit left in the address.
    const here = `${window.location.origin}${window.location.pathname}`
    api.cardLink(here).then(
      ({ url }) => {
        window.location.assign(url)
      },
      () => {
        setOpening(false)
        setFailed(true)
      },
    )
  }
  const text = (key: string, values: Record<string, string> = {}) =>
    t(`subscription.cards.${key}`, values)
  const main = view.cards.find((c) => c.primary)
  const others = view.cards.filter((c) => c !== main)
  const expires = (month: number, year: number) => text('expires', { exp: expiry(month, year) })

  return (
    <section aria-labelledby="cards-heading" className="vs-card">
      <h2 id="cards-heading">{text('title')}</h2>

      {main ? (
        <div role="group" aria-label={text('main')} className="vs-cardface vs-feature">
          <p className="gap-3 flex items-center justify-between">
            <span className="vs-cardface-pill">
              <Icon name="check" size={13} />
              {text('main')}
            </span>
            <span className="font-semibold tracking-wider">{main.brand}</span>
          </p>
          <p className="text-xl tracking-widest">•••• •••• •••• {main.last4}</p>
          <p className="gap-3 text-sm flex justify-between">
            <span className="min-w-0 truncate">{view.holder}</span>
            <span aria-hidden="true">{expiry(main.expMonth, main.expYear)}</span>
            <span className="sr-only">{expires(main.expMonth, main.expYear)}</span>
          </p>
        </div>
      ) : (
        <p className="vs-cardface vs-cardface-none vs-dashed">
          <Icon name="card" size={28} />
          {text('none')}
        </p>
      )}

      {others.length > 0 && (
        <div className="gap-2 flex flex-col">
          <h3 className="text-vs-muted">{text('others')}</h3>
          <ul className="gap-2 flex flex-col">
            {others.map((card) => (
              <li key={card.id} className="vs-cardrow">
                <span className="vs-cardrow-tile">
                  <Icon name="card" size={18} />
                </span>
                <span className="min-w-0 flex flex-col">
                  <span className="text-sm font-medium">
                    {card.brand} •••• {card.last4}
                  </span>
                  <span className="text-xs text-vs-muted">
                    {expires(card.expMonth, card.expYear)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
          <p className="vs-help">{text('order')}</p>
        </div>
      )}

      {owing && (
        <button
          type="button"
          className="vs-btn vs-btn-lg w-full"
          disabled={retrying || view.pending}
          onClick={() => void retry()}
        >
          {retrying ? (
            <>
              <Spinner />
              {text('retrying')}
            </>
          ) : (
            <>
              <Icon name="refresh" size={18} />
              {text('retry')}
            </>
          )}
        </button>
      )}
      {outcome && refusals[outcome] && (
        <p role="alert" className="vs-error">
          {text(refusals[outcome])}
        </p>
      )}

      {failed && (
        <p role="alert" className="vs-error">
          {text('addFailed')}
        </p>
      )}
      <button
        type="button"
        className={
          view.cards.length > 0 ? 'vs-btn vs-btn-sec vs-btn-lg w-full' : 'vs-btn vs-btn-lg w-full'
        }
        disabled={opening || retrying}
        onClick={add}
      >
        {opening ? (
          <>
            <Spinner />
            {text('opening')}
          </>
        ) : (
          <>
            <Icon name="plus" size={18} />
            {text('add')}
            <Icon name="external" size={15} />
          </>
        )}
      </button>

      {view.consent && (
        <p className="vs-consent">
          <Icon name="check" size={16} />
          <span>
            {text('consent', {
              date: day(t, view.consent.at, true),
              version: view.consent.termsVersion,
            })}
          </span>
        </p>
      )}
      <p className="vs-help gap-3 flex">
        <span className="shrink-0">
          <Icon name="shield" size={18} />
        </span>
        <span>{text('safe')}</span>
      </p>
    </section>
  )
}
