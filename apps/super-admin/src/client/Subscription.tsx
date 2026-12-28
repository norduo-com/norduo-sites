/* The Áskrift tab, read only: what the client pays with, what it pays and what comes next. */
import type { AmountLine, ClientPage, DunningSteps, PlanMonths } from '@norduo/billing/admin'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'

import { cardExpiry, date, dayOf, longDate, money, shortMonth } from '../format'
import { Tile } from '../ui'

const cardName = (card: { brand: string; last4: string }) => `${card.brand} •••• ${card.last4}`

export function Subscription({ data }: { data: ClientPage }) {
  return (
    <div className="cols">
      <div className="l">
        <Cards data={data} />
        {data.cancel && <Cancellation cancel={data.cancel} ended={data.endedOn !== null} />}
        <Price data={data} />
        <Discounts data={data} />
        <Credits data={data} />
      </div>
      <div className="rc">
        <NextPayment data={data} />
        {data.dunning && <Dunning dunning={data.dunning} locked={data.lockedOn !== null} />}
      </div>
    </div>
  )
}

function Cards({ data }: { data: ClientPage }) {
  const { t } = useTranslation()
  const { cards, consents, pendingPlanMonths, row, plans } = data
  const pending = plans.find((p) => p.months === pendingPlanMonths)
  return (
    <section className="card">
      <h3>{t('cards.title')}</h3>
      <div className="row">
        {cards.map((card) => (
          <span key={card.id} className="tile g">
            <span>
              <b>{cardName(card)}</b>
              {t(card.primary ? 'cards.main' : 'cards.backup', { expiry: cardExpiry(t, card) })}
            </span>
          </span>
        ))}
        {cards.length === 0 && (
          <span className="tile g">
            <span>{t('cards.none')}</span>
          </span>
        )}
      </div>
      <p className="sub">{t('cards.note')}</p>
      {consents.length > 0 && (
        <div>
          <h4 className="font-semibold text-[13px]">{t('cards.consents')}</h4>
          <ul className="log">
            {consents.map((consent) => (
              <li key={consent.id}>
                <small>{consent.termsVersion}</small>
                <span>
                  {t('cards.consent', {
                    card: cardName(consent),
                    date: date(t, consent.at),
                    user: consent.userEmail,
                  })}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {pending && (
        <Tile tone="i" title={t('pendingPlan.title')}>
          {t('pendingPlan.text', {
            from: t(`cycle.${String(row.planMonths)}`),
            to: t(`cycle.${String(pending.months)}`),
            amount: money(t, pending.total),
          })}
        </Tile>
      )}
    </section>
  )
}

function Cancellation({
  cancel,
  ended,
}: {
  cancel: NonNullable<ClientPage['cancel']>
  ended: boolean
}) {
  const { t } = useTranslation()
  return (
    <section className="cancel-box" aria-label={t('cancellation.title')}>
      <div className="row between">
        <b>
          {cancel.requestedAt
            ? t('cancellation.registered', { date: date(t, cancel.requestedAt) })
            : t('cancellation.title')}
        </b>
        <span className="pill o">
          {t(ended ? 'cancellation.ended' : 'cancellation.ends', { date: date(t, cancel.on) })}
        </span>
      </div>
      <span>
        <b>{t('cancellation.reason')}</b> {cancel.reason ?? t('cancellation.noReason')}
      </span>
      {cancel.note && <blockquote>{t('cancellation.quote', { text: cancel.note })}</blockquote>}
    </section>
  )
}

function Price({ data }: { data: ClientPage }) {
  const { t } = useTranslation()
  const { monthlyPriceOre, plans, pendingPrice } = data
  return (
    <section className="card">
      <h3>{t('price.title')}</h3>
      <dl className="facts">
        <dt>{t('price.base')}</dt>
        <dd>{money(t, monthlyPriceOre)}</dd>
        <dt>{t('price.byCycle')}</dt>
        <dd>
          {plans.map((plan) => (
            <div key={plan.months}>
              {t('price.cycleAmount', {
                cycle: t(`cycle.${String(plan.months)}`),
                amount: money(t, plan.total),
              })}
            </div>
          ))}
        </dd>
      </dl>
      {pendingPrice && (
        <Tile
          tone="i"
          title={t('price.pending', {
            amount: money(t, pendingPrice.priceOre),
            date: longDate(t, pendingPrice.from),
          })}
        >
          {t('price.pendingText', { amount: money(t, monthlyPriceOre) })}
        </Tile>
      )}
    </section>
  )
}

function Discounts({ data }: { data: ClientPage }) {
  const { t } = useTranslation()
  return (
    <section className="card">
      <div>
        <h3>{t('discounts.title')}</h3>
        <p className="sub">{t('discounts.note')}</p>
      </div>
      {data.discounts.length ? (
        <ul className="gap-2 flex flex-col">
          {data.discounts.map((d) => (
            <li key={d.id} className="item">
              <b>{d.label}</b>
              <small>
                {d.kind === 'percent'
                  ? t('discounts.percent', { value: d.value })
                  : money(t, d.value)}
                {' · '}
                {d.paymentsTotal === null
                  ? t('discounts.forever')
                  : t('discounts.left', {
                      left: d.paymentsTotal - d.paymentsUsed,
                      total: d.paymentsTotal,
                    })}
              </small>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sub">{t('discounts.none')}</p>
      )}
    </section>
  )
}

function Credits({ data }: { data: ClientPage }) {
  const { t } = useTranslation()
  return (
    <section className="card">
      <div>
        <h3>{t('credits.title')}</h3>
        <p className="sub">{t('credits.note')}</p>
      </div>
      {data.credits.length ? (
        <ul className="gap-2 flex flex-col">
          {data.credits.map((credit) => (
            <li key={credit.id} className="item">
              <b>{credit.label}</b>
              <small>{money(t, credit.amount)}</small>
            </li>
          ))}
        </ul>
      ) : (
        <p className="sub">{t('credits.none')}</p>
      )}
    </section>
  )
}

/** What the panel is about: what is owed, the next payment, or why there is none. */
function panelTitle(t: TFunction, data: ClientPage): string {
  const { payment, row } = data
  if (!payment) {
    return t(row.status === 'noCard' ? 'payment.waitingForCard' : 'payment.none')
  }
  if (!data.failedSince) return t('payment.next', { date: date(t, payment.date) })
  return t(row.status === 'locked' ? 'payment.lockedOwed' : 'payment.owed')
}

function panelLines(
  t: TFunction,
  data: ClientPage,
): { key: string; label: string; value?: string }[] {
  const { payment, row } = data
  if (payment) {
    const several = payment.lines.filter((l) => l.kind === 'plan').length > 1
    const label = (line: AmountLine) => {
      if (line.kind !== 'plan') return line.label
      const plan = t(`payment.plan.${String(line.months)}`)
      return several ? t('payment.planFrom', { plan, month: shortMonth(t, line.from) }) : plan
    }
    return payment.lines.map((line, i) => ({
      key: String(i),
      label: label(line),
      value: money(t, line.amount),
    }))
  }
  if (data.cancel) {
    return [
      {
        key: 'cancel',
        label: t('payment.cancel'),
        value: data.cancel.reason ?? t('cancellation.noReason'),
      },
    ]
  }
  if (row.status === 'paused' && data.pausedOn) {
    return [{ key: 'paused', label: t('payment.pausedSince'), value: date(t, data.pausedOn) }]
  }
  if (row.status === 'noCard') {
    const months: PlanMonths = row.planMonths
    const plan = data.plans.find((p) => p.months === months)
    if (!plan) return []
    return [
      { key: 'plan', label: t(`payment.plan.${String(months)}`), value: money(t, plan.total) },
    ]
  }
  return []
}

function NextPayment({ data }: { data: ClientPage }) {
  const { t } = useTranslation()
  const title = panelTitle(t, data)
  return (
    <section className="preview" aria-label={title}>
      <span className="kicker">{title}</span>
      {panelLines(t, data).map((line) => (
        <div key={line.key} className="ln">
          <span>{line.label}</span>
          <span>{line.value}</span>
        </div>
      ))}
      <div className="tot">
        <span>{t('payment.total')}</span>
        <b>{data.payment ? money(t, data.payment.total) : '—'}</b>
      </div>
    </section>
  )
}

/** When the tries, the warning and the lock fall. */
function Dunning({ dunning, locked }: { dunning: DunningSteps; locked: boolean }) {
  const { t } = useTranslation()
  const done = locked ? ' ✓' : ` · ${t('dunning.planned')}`
  return (
    <section className="card">
      <h3>{t('dunning.title')}</h3>
      <ul className="log">
        {dunning.tries.map((step, i) => (
          <li key={step.date}>
            <small>{dayOf(t, step.date)}</small>
            <span>
              {t('dunning.try', { n: i + 1 })} · {t(`dunning.${step.state}`)}
            </span>
          </li>
        ))}
        <li>
          <small>{dayOf(t, dunning.warningOn)}</small>
          <span>
            {t('dunning.warning')}
            {done}
          </span>
        </li>
        <li>
          <small>{dayOf(t, dunning.lockOn)}</small>
          <span>
            {t('dunning.lock')}
            {done}
          </span>
        </li>
      </ul>
    </section>
  )
}
