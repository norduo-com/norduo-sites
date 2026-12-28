import { useTranslation } from 'react-i18next'

import type { SubscriptionState, SubscriptionView } from '../../subscription'
import { Icon } from '../Icon'
import { day, decimal, dkk, isk } from './format'

const statusTones: Record<SubscriptionState, string> = {
  locked: 'vs-badge-danger',
  ended: '',
  cancelled: 'vs-badge-warn',
  failed: 'vs-badge-danger',
  noCard: 'vs-badge-warn',
  paused: '',
  active: 'vs-badge-ok',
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
    <section aria-labelledby="plans-heading" className="vs-card">
      <div className="gap-3 flex items-start justify-between">
        <div>
          <h2 id="plans-heading">{text('title')}</h2>
          <p className="text-sm text-vs-muted">{text('intro')}</p>
        </div>
        <span className={`vs-badge ${view.pending ? 'vs-badge-info' : statusTones[view.state]}`}>
          {t(`subscription.status.${view.pending ? 'pending' : view.state}`, {
            n: view.failedTries,
          })}
        </span>
      </div>

      <ul className="vs-plans">
        {view.plans.map((plan) => {
          const current = plan.months === view.planMonths
          const pending = plan.months === view.pendingPlanMonths
          return (
            <li key={plan.months} aria-current={current ? 'true' : undefined} className="vs-plan">
              <span className="vs-plan-top">
                <span>
                  {current && (
                    <span className="vs-plan-current">
                      <Icon name="check" size={14} />
                      {text('current')}
                    </span>
                  )}
                  {pending && (
                    <span className="vs-badge vs-badge-info">
                      {pendingFrom
                        ? text('pending', { date: pendingFrom })
                        : text('pendingUndated')}
                    </span>
                  )}
                </span>
                {plan.discountPercent > 0 && (
                  <span className="vs-badge vs-badge-ok">−{plan.discountPercent}%</span>
                )}
              </span>
              <span className="font-medium">{name(plan.months)}</span>
              <span className="vs-plan-price">
                {dkk(plan.perMonth)} <span>{text('perMonth')}</span>
              </span>
              {view.iskRate !== null && (
                <span className="text-sm text-vs-muted">≈ {isk(plan.perMonth, view.iskRate)}</span>
              )}
              <span className="vs-plan-paid">
                {text(`paid.${String(plan.months)}`, { amount: dkk(plan.total) })}
              </span>
              {plan.saved > 0 && (
                <span className="text-sm font-medium text-vs-ok">
                  {text(`saved.${String(plan.months)}`, { amount: dkk(plan.saved) })}
                </span>
              )}
            </li>
          )
        })}
      </ul>

      {view.pendingPlanMonths !== null && (
        <p className="vs-banner">
          <Icon name="calendar" />
          <span>
            {text(pendingFrom ? 'pendingNote' : 'pendingNoteUndated', {
              date: pendingFrom ?? '',
              plan: name(view.pendingPlanMonths),
              current: name(view.planMonths),
            })}
          </span>
        </p>
      )}
      {view.iskRate !== null && view.iskRateDate !== null && (
        <p className="vs-help">
          {text('currency', {
            rate: decimal(view.iskRate),
            date: day(t, view.iskRateDate, true),
          })}
        </p>
      )}
    </section>
  )
}
