import { useTranslation } from 'react-i18next'

import type { AmountLine, SubscriptionCard, SubscriptionView } from '../../subscription'
import { Icon } from '../Icon'
import { day, daysUntil, dkk, isk, isSingular } from './format'

type Tone = 'plain' | 'feature' | 'danger' | 'info'

const tones: Record<Tone, string> = {
  plain: 'vs-pay-plain vs-dashed',
  info: 'vs-pay-info',
  feature: 'vs-feature',
  danger: 'vs-feature-danger',
}

interface Words {
  tone: Tone
  kicker: string
  heading: string
  note: string
}

/** The panel across the top: what is paid next, or why nothing is. */
export function NextPayment({ view }: { view: SubscriptionView }) {
  const { t } = useTranslation('vefstjorn')
  const { state, payment, dunning } = view
  const text = (key: string, values: Record<string, string | number> = {}) =>
    t(`subscription.panel.${key}`, values)
  const date = (iso: string) => day(t, iso)

  const words = ((): Words => {
    const nothing: Words = {
      tone: 'plain',
      kicker: text('nextPayment'),
      heading: text('nothingScheduled'),
      note: '',
    }
    const owed = (): Words => {
      if (!payment || !dunning) return nothing
      const next = dunning.tries.find((s) => s.state === 'next')
      return {
        tone: 'danger',
        kicker: text('failedKicker'),
        heading: date(payment.date),
        note: next
          ? text('nextTry', { n: view.failedTries, date: day(t, next.date, true) })
          : text('lastTry', { date: day(t, dunning.lockOn, true) }),
      }
    }
    // With the bank: the amount takes the date's place, and nothing else is said about it.
    if (view.pending && payment) {
      return {
        tone: 'info',
        kicker: text('pendingKicker'),
        heading: dkk(payment.total),
        note: text('pendingNote'),
      }
    }
    switch (state) {
      case 'ended':
        return {
          tone: 'plain',
          kicker: text('endedKicker'),
          heading: text('ended'),
          note: view.contentKeptUntil
            ? text('keptUntil', { date: date(view.contentKeptUntil) })
            : '',
        }
      case 'locked':
        return {
          tone: 'danger',
          kicker: text('lockedKicker'),
          heading: view.lockedOn ? text('lockedSince', { date: date(view.lockedOn) }) : '',
          // Two periods on the bill: the unpaid month and the new one.
          note: payment
            ? text(
                payment.lines.filter((line) => line.kind === 'plan').length > 1
                  ? 'lockedMonthly'
                  : 'lockedPeriod',
              )
            : '',
        }
      case 'cancelled':
        // What is still owed comes first, with the day it ends after it.
        if (payment) {
          const words = owed()
          if (!view.cancelOn) return words
          const ends = text('cancelledOn', { date: date(view.cancelOn) })
          return { ...words, note: `${words.note} ${ends}.` }
        }
        return {
          tone: 'plain',
          kicker: text('cancelledKicker'),
          heading: view.cancelOn ? text('cancelledOn', { date: date(view.cancelOn) }) : '',
          note: text('cancelledNote'),
        }
      case 'failed':
        return owed()
      case 'noCard':
        return { ...nothing, note: text('noCard') }
      case 'paused':
        return { ...nothing, kicker: text('pausedKicker'), note: text('pausedNote') }
      case 'active': {
        if (!payment) return nothing
        const days = daysUntil(payment.date)
        return {
          tone: 'feature',
          kicker: text('nextPayment'),
          heading: date(payment.date),
          note: days <= 0 ? text('today') : text(isSingular(days) ? 'oneDay' : 'days', { days }),
        }
      }
    }
  })()

  return (
    <section aria-label={words.kicker} className={`vs-pay ${tones[words.tone]}`}>
      <div className="vs-pay-text">
        <p className="vs-pay-kicker">{words.kicker}</p>
        <p className="vs-pay-date">{words.heading}</p>
        {words.note && <p className="vs-pay-note">{words.note}</p>}
      </div>
      {payment && words.tone !== 'info' && <Amount view={view} />}
    </section>
  )
}

const primaryOf = (cards: readonly SubscriptionCard[]) => cards.find((c) => c.primary)

/** The amount and the card, or line by line when there is more than the plan itself. */
function Amount({ view }: { view: SubscriptionView }) {
  const { t } = useTranslation('vefstjorn')
  const { payment, iskRate, state } = view
  if (!payment) return null
  const card = primaryOf(view.cards)
  const cardText = card ? `${card.brand} •••• ${card.last4}` : t('subscription.panel.noCardShort')
  const approx =
    iskRate !== null && t('subscription.panel.approx', { amount: isk(payment.total, iskRate) })
  const lineText = (line: AmountLine) =>
    line.kind === 'plan'
      ? t(`subscription.line.${String(line.months)}`, { date: day(t, line.from, true) })
      : line.label

  const cardPill = (
    <span className="vs-pay-card">
      <Icon name="card" size={16} />
      {cardText}
    </span>
  )

  if (payment.lines.length === 1) {
    return (
      <div className="vs-pay-amount">
        <p className="vs-pay-total">{dkk(payment.total)}</p>
        {approx && <p className="vs-pay-note">{approx}</p>}
        <p>{cardPill}</p>
      </div>
    )
  }

  return (
    <div className="vs-bill">
      <ul className="gap-2 flex flex-col">
        {payment.lines.map((line, i) => (
          <li key={i}>
            <span>{lineText(line)}</span>
            <span className="whitespace-nowrap">{dkk(line.amount)}</span>
          </li>
        ))}
      </ul>
      <p className="vs-bill-total">
        <span>{t(`subscription.panel.${state === 'locked' ? 'due' : 'total'}`)}</span>
        <span>{dkk(payment.total)}</span>
      </p>
      <p className="vs-bill-foot">
        <span>{approx}</span>
        {cardPill}
      </p>
    </div>
  )
}
