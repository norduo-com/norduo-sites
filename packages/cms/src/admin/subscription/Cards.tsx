import { useTranslation } from 'react-i18next'

import type { SubscriptionView } from '../../subscription'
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
    <section
      aria-labelledby="cards-heading"
      className="gap-3 bg-white flex flex-col rounded-card p-tp"
    >
      <h2 id="cards-heading" className="text-xl">
        {text('title')}
      </h2>

      {main ? (
        <div className="max-w-80 bg-neutral-900 p-5 text-white flex aspect-[1.586] w-full flex-col justify-between rounded-img">
          <p className="flex items-center justify-between">
            <span className="bg-white/20 px-2 py-0.5 text-xs font-semibold rounded-full">
              {text('main')}
            </span>
            <span className="font-semibold">{main.brand}</span>
          </p>
          <p className="text-xl tracking-widest">•••• {main.last4}</p>
          <p className="text-sm">{expires(main.expMonth, main.expYear)}</p>
        </div>
      ) : (
        <p className="max-w-80 border-neutral-300 text-sm text-neutral-600 flex aspect-[1.586] w-full items-center justify-center rounded-img border-2 border-dashed">
          {text('none')}
        </p>
      )}

      {others.length > 0 && (
        <div className="gap-2 flex flex-col">
          <h3 className="text-sm text-neutral-600">{text('others')}</h3>
          <ul className="gap-2 flex flex-col">
            {others.map((card) => (
              <li
                key={card.id}
                className="border-neutral-200 px-3 py-2 flex flex-col rounded-img border"
              >
                <span className="text-sm font-medium">
                  {card.brand} •••• {card.last4}
                </span>
                <span className="text-xs text-neutral-600">
                  {expires(card.expMonth, card.expYear)}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-sm text-neutral-600">{text('order')}</p>
        </div>
      )}

      {view.consent && (
        <p className="bg-neutral-50 text-sm rounded-img p-cp">
          {text('consent', {
            date: day(t, view.consent.at, true),
            version: view.consent.termsVersion,
          })}
        </p>
      )}
      <p className="text-sm text-neutral-600">{text('safe')}</p>
    </section>
  )
}
