import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import type { DunningSteps, SubscriptionView } from '../../subscription'
import { Icon } from '../Icon'
import { day } from './format'

type Mark = 'failed' | 'next' | 'waiting' | 'closing' | 'closed'

const marks: Record<Mark, string> = {
  failed: 'vs-mark-failed',
  next: 'vs-mark-next',
  waiting: '',
  closing: 'vs-mark-closing',
  closed: 'vs-mark-closed',
}

interface Step {
  mark: Mark
  symbol: ReactNode
  title: string
  note: string
}

/** What happens while a payment is unpaid: the three tries, the warning, the closing. */
export function Steps({ view, steps }: { view: SubscriptionView; steps: DunningSteps }) {
  const { t } = useTranslation('vefstjorn')
  const text = (key: string, values: Record<string, string | number> = {}) =>
    t(`subscription.steps.${key}`, values)
  const locked = view.state === 'locked'
  const retrying = steps.tries.some((s) => s.state === 'next')

  const list: Step[] = [
    ...steps.tries.map((s, i): Step => ({
      mark: s.state === 'planned' ? 'waiting' : s.state,
      symbol: s.state === 'failed' ? <Icon name="close" size={14} /> : i + 1,
      title: text('try', { n: i + 1 }),
      note: [day(t, s.date), text(s.state), ...(s.emailed ? [text('emailed')] : [])].join(' · '),
    })),
    {
      mark: locked ? 'failed' : 'waiting',
      symbol: <Icon name="mail" size={14} />,
      title: text('warning'),
      note: `${day(t, steps.warningOn)} · ${text('warningNote')}`,
    },
    {
      mark: locked ? 'closed' : 'closing',
      symbol: <Icon name="lock" size={14} />,
      title: text(locked ? 'locked' : 'lock'),
      note: `${day(t, steps.lockOn)} · ${text('lockNote')}`,
    },
  ]

  return (
    <section aria-labelledby="steps-heading" className="vs-card">
      <div>
        <h2 id="steps-heading">{text('title')}</h2>
        <p className="text-sm text-vs-muted">
          {text(locked ? 'hintLocked' : retrying ? 'hintRetry' : 'hintLast')}
        </p>
      </div>
      <ol className="flex flex-col">
        {list.map((step) => (
          <li key={step.title} className="vs-step">
            <span aria-hidden="true" className={`vs-mark ${marks[step.mark]}`}>
              {step.symbol}
            </span>
            <span className="pt-1 flex flex-col">
              <span className="font-medium">{step.title}</span>
              <span className="text-sm text-vs-muted">{step.note}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}
