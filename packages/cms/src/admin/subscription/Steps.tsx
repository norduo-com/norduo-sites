import { useTranslation } from 'react-i18next'

import type { DunningSteps, SubscriptionView } from '../../subscription'
import { day } from './format'

type Mark = 'failed' | 'next' | 'waiting' | 'closed'

const marks: Record<Mark, string> = {
  failed: 'bg-red-100 text-red-800',
  next: 'bg-neutral-900 text-white',
  waiting: 'bg-neutral-200 text-neutral-700',
  closed: 'bg-red-800 text-white',
}

interface Step {
  mark: Mark
  symbol: string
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
      symbol: s.state === 'failed' ? '✕' : String(i + 1),
      title: text('try', { n: i + 1 }),
      note: `${day(t, s.date)} · ${text(s.state)}`,
    })),
    {
      mark: locked ? 'failed' : 'waiting',
      symbol: '!',
      title: text('warning'),
      note: `${day(t, steps.warningOn)} · ${text('warningNote')}`,
    },
    {
      mark: locked ? 'closed' : 'waiting',
      symbol: '●',
      title: text(locked ? 'locked' : 'lock'),
      note: `${day(t, steps.lockOn)} · ${text('lockNote')}`,
    },
  ]

  return (
    <section
      aria-labelledby="steps-heading"
      className="gap-3 bg-white flex flex-col rounded-card p-tp"
    >
      <div>
        <h2 id="steps-heading" className="text-xl">
          {text('title')}
        </h2>
        <p className="text-sm text-neutral-600">
          {text(locked ? 'hintLocked' : retrying ? 'hintRetry' : 'hintLast')}
        </p>
      </div>
      <ol className="gap-3 flex flex-col">
        {list.map((step) => (
          <li key={step.title} className="gap-3 flex items-start">
            <span
              aria-hidden="true"
              className={`size-8 text-sm font-semibold flex shrink-0 items-center justify-center rounded-full ${marks[step.mark]}`}
            >
              {step.symbol}
            </span>
            <span className="flex flex-col">
              <span className="font-medium">{step.title}</span>
              <span className="text-sm text-neutral-600">{step.note}</span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}
