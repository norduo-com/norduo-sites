import { useTranslation } from 'react-i18next'

import type { SubscriptionState, SubscriptionView } from '../../subscription'
import { day, dkk, isk } from './format'

const statusTones: Record<SubscriptionState, string> = {
  locked: 'bg-red-100 text-red-800',
  ended: 'bg-neutral-200 text-neutral-800',
  cancelled: 'bg-orange-100 text-orange-900',
  failed: 'bg-red-100 text-red-800',
  noCard: 'bg-orange-100 text-orange-900',
  paused: 'bg-neutral-200 text-neutral-800',
  active: 'bg-green-100 text-green-900',
}

/** The three ways to pay, with the current one marked. Changing it isn't offered here. */
export function Plans({ view }: { view: SubscriptionView }) {
  const { t } = useTranslation('vefstjorn')
  const text = (key: string, values: Record<string, string | number> = {}) =>
    t(`subscription.plans.${key}`, values)
  const name = (months: number) => text(`name.${String(months)}`)
  // Only an active subscription has a day ahead that the change can be dated to.
  const pendingFrom =
    view.state === 'active' && view.nextChargeOn ? day(t, view.nextChargeOn, true) : null

  return (
    <section
      aria-labelledby="plans-heading"
      className="gap-3 bg-white flex flex-col rounded-card p-tp"
    >
      <div className="gap-3 flex flex-wrap items-start justify-between">
        <div>
          <h2 id="plans-heading" className="text-xl">
            {text('title')}
          </h2>
          <p className="text-sm text-neutral-600">{text('intro')}</p>
        </div>
        <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${statusTones[view.state]}`}>
          {t(`subscription.status.${view.state}`, { n: view.failedTries })}
        </span>
      </div>

      <ul className="gap-3 grid grid-cols-[repeat(auto-fit,minmax(min(200px,100%),1fr))]">
        {view.plans.map((plan) => {
          const current = plan.months === view.planMonths
          const pending = plan.months === view.pendingPlanMonths
          return (
            <li
              key={plan.months}
              aria-current={current ? 'true' : undefined}
              className={`gap-1 flex flex-col rounded-img border-2 p-cp ${
                current ? 'border-green-700 bg-green-100' : 'border-neutral-200'
              }`}
            >
              <span className="min-h-6 gap-2 text-xs font-medium flex items-center justify-between">
                <span>
                  {current && text('current')}
                  {pending && (
                    <span className="rounded-md bg-blue-100 px-2 py-0.5 text-blue-900">
                      {pendingFrom
                        ? text('pending', { date: pendingFrom })
                        : text('pendingUndated')}
                    </span>
                  )}
                </span>
                {plan.discountPercent > 0 && <span>−{plan.discountPercent}%</span>}
              </span>
              <span className="font-medium">{name(plan.months)}</span>
              <span className="text-3xl font-light">
                {dkk(plan.perMonth)} <span className="text-sm">{text('perMonth')}</span>
              </span>
              {view.iskRate !== null && (
                <span className="text-sm text-neutral-600">
                  ≈ {isk(plan.perMonth, view.iskRate)}
                </span>
              )}
              <span className="border-neutral-300 pt-2 text-sm font-medium border-t">
                {text(`paid.${String(plan.months)}`, { amount: dkk(plan.total) })}
              </span>
              {plan.saved > 0 && (
                <span className="text-sm text-neutral-700">
                  {text(`saved.${String(plan.months)}`, { amount: dkk(plan.saved) })}
                </span>
              )}
            </li>
          )
        })}
      </ul>

      {view.pendingPlanMonths !== null && (
        <p className="bg-blue-100 text-sm text-blue-900 rounded-img p-cp">
          {text(pendingFrom ? 'pendingNote' : 'pendingNoteUndated', {
            date: pendingFrom ?? '',
            plan: name(view.pendingPlanMonths),
            current: name(view.planMonths),
          })}
        </p>
      )}
      <p className="text-sm text-neutral-600">{text('currency')}</p>
    </section>
  )
}
