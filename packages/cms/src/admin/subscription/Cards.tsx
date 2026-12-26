import { useTranslation } from 'react-i18next'

import type { SubscriptionView } from '../../subscription'
import { Icon } from '../Icon'
import { day, expiry } from './format'

/** The cards on file, main one first, and the consent behind them. */
export function Cards({ view }: { view: SubscriptionView }) {
  const { t } = useTranslation('vefstjorn')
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
