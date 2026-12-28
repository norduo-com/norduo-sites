import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { SubscriptionCard, SubscriptionView } from '../../subscription'
import type { AdminApi } from '../api'
import { Icon } from '../Icon'
import { Spinner } from '../Spinner'
import { type CardChange, CardConfirm, changeCode } from './CardConfirm'
import { day, expiry } from './format'

const cardName = (card: SubscriptionCard) => `${card.brand} •••• ${card.last4}`

/**
 * The cards on file, main one first, the consent behind them, and a way to add one. A backup
 * card can be made the main one or removed; the main card stays while there is another.
 */
export function Cards({
  view,
  api,
  onChange,
}: {
  view: SubscriptionView
  api: AdminApi
  /** The subscription as billing has it after a change. */
  onChange: (view: SubscriptionView) => void
}) {
  const { t } = useTranslation('vefstjorn')
  const [opening, setOpening] = useState(false)
  const [failed, setFailed] = useState(false)
  // One question at a time, and one change on its way at a time.
  const [asking, setAsking] = useState<{ change: CardChange; card: SubscriptionCard } | null>(null)
  const [busy, setBusy] = useState(false)
  const [code, setCode] = useState<string | null>(null)
  const [done, setDone] = useState<{ change: CardChange; card: string } | null>(null)
  const asker = useRef<HTMLButtonElement | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)

  const ask = (change: CardChange, card: SubscriptionCard, button: HTMLButtonElement) => {
    asker.current = button
    setCode(null)
    setDone(null)
    setAsking({ change, card })
  }
  const cancel = () => {
    setAsking(null)
    asker.current?.focus()
  }
  const confirm = () => {
    if (!asking) return
    const { change, card } = asking
    setBusy(true)
    setCode(null)
    const sent = change === 'primary' ? api.makePrimaryCard(card.id) : api.removeCard(card.id)
    sent.then(
      (next) => {
        onChange(next)
        setBusy(false)
        setAsking(null)
        setDone({ change, card: cardName(card) })
        // The button that asked is gone with its row, or now says something else.
        heading.current?.focus()
      },
      (err: unknown) => {
        setBusy(false)
        setCode(changeCode(err))
      },
    )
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
  const confirmFor = (card: SubscriptionCard) =>
    asking?.card.id === card.id && (
      <CardConfirm
        change={asking.change}
        card={cardName(card)}
        busy={busy}
        code={code}
        onCancel={cancel}
        onConfirm={confirm}
      />
    )
  // The only card can go once the subscription has ended; billing refuses it before that.
  const lastRemovable = view.state === 'ended' && view.cards.length === 1

  return (
    <section aria-labelledby="cards-heading" className="vs-card">
      <h2 id="cards-heading" ref={heading} tabIndex={-1}>
        {text('title')}
      </h2>

      <p role="status" className={done ? 'vs-banner vs-banner-ok' : 'sr-only'}>
        {done && (
          <>
            <Icon name="check" />
            <span>{text(`done.${done.change}`, { card: done.card })}</span>
          </>
        )}
      </p>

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

      {main && lastRemovable && (
        <>
          <button
            type="button"
            aria-label={text('removeOnly', { card: cardName(main) })}
            disabled={busy}
            onClick={(e) => {
              ask('remove', main, e.currentTarget)
            }}
            className="vs-link vs-link-danger self-start"
          >
            {text('removeOnlyShort')}
          </button>
          {confirmFor(main)}
        </>
      )}

      {others.length > 0 && (
        <div className="gap-2 flex flex-col">
          <h3 className="text-vs-muted">{text('others')}</h3>
          <ul className="gap-2 flex flex-col">
            {others.map((card) => (
              <li key={card.id} className="gap-2 flex flex-col">
                <div className="vs-cardrow">
                  <span className="vs-cardrow-tile">
                    <Icon name="card" size={18} />
                  </span>
                  <span className="min-w-0 flex flex-col items-start">
                    <span className="text-sm font-medium">{cardName(card)}</span>
                    <span className="text-xs text-vs-muted">
                      {expires(card.expMonth, card.expYear)}
                    </span>
                    <button
                      type="button"
                      aria-label={text('makePrimaryOf', { card: cardName(card) })}
                      disabled={busy}
                      onClick={(e) => {
                        ask('primary', card, e.currentTarget)
                      }}
                      className="vs-link -ml-2.5"
                    >
                      {text('makePrimary')}
                    </button>
                  </span>
                  <button
                    type="button"
                    aria-label={text('removeOf', { card: cardName(card) })}
                    disabled={busy}
                    onClick={(e) => {
                      ask('remove', card, e.currentTarget)
                    }}
                    className="vs-link vs-link-danger size-9 p-0 ml-auto shrink-0"
                  >
                    <Icon name="close" size={16} />
                  </button>
                </div>
                {confirmFor(card)}
              </li>
            ))}
          </ul>
          <p className="vs-help">{text('order')}</p>
        </div>
      )}

      {failed && (
        <p role="alert" className="vs-error">
          {text('addFailed')}
        </p>
      )}
      <button
        type="button"
        className={
          // Solid only while there is no card at all.
          view.cards.length > 0 ? 'vs-btn vs-btn-lg vs-btn-sec w-full' : 'vs-btn vs-btn-lg w-full'
        }
        disabled={opening}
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
