import { useEffect, useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import type { CardRefusal } from '../../subscription'
import { ApiError } from '../api'
import { Spinner } from '../Spinner'

export type CardChange = 'primary' | 'remove'

/** What a failed change is logged as on the server: its code, or the status without one. */
export function changeCode(err: unknown): string {
  if (!(err instanceof ApiError)) return 'network'
  const code = (err.body as { error?: unknown } | null)?.error
  return typeof code === 'string' ? code : `HTTP ${String(err.status)}`
}

const REFUSALS: readonly CardRefusal[] = ['notFound', 'primary', 'lastCard', 'pending']

/**
 * The question before a card is made primary or removed, asked in place. A change that fails
 * keeps it open with the reason, so it can be tried again or left.
 */
export function CardConfirm({
  change,
  card,
  busy,
  code,
  onCancel,
  onConfirm,
}: {
  change: CardChange
  /** The card as the list names it: brand and last four. */
  card: string
  busy: boolean
  /** Why the last try failed, or null. */
  code: string | null
  onCancel: () => void
  onConfirm: () => void
}) {
  const { t } = useTranslation('vefstjorn')
  const questionId = useId()
  // The way out has the focus when the question appears, as in the delete dialog.
  const cancelButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    cancelButton.current?.focus()
  }, [])
  const text = (key: string, values: Record<string, string> = {}) =>
    t(`subscription.cards.${key}`, values)
  const reason = REFUSALS.find((r) => r === code)

  return (
    <div
      role="group"
      aria-labelledby={questionId}
      className={`vs-box text-sm border-transparent ${change === 'remove' ? 'bg-vs-danger-bg' : 'bg-vs-warn-bg'}`}
    >
      <p id={questionId}>{text(`ask.${change}`, { card })}</p>
      {code !== null && (
        <p role="alert" className="vs-error">
          {text(reason ? `refused.${reason}` : `changeFailed.${change}`)} ({code})
        </p>
      )}
      <div className="gap-2 flex flex-wrap items-center">
        <button
          type="button"
          ref={cancelButton}
          disabled={busy}
          onClick={onCancel}
          className="vs-btn vs-btn-sec vs-btn-sm"
        >
          {t('actions.cancel')}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onConfirm}
          className={`vs-btn vs-btn-sm ${change === 'remove' ? 'vs-btn-danger-solid' : ''}`}
        >
          {busy && <Spinner />}
          {text(busy ? `changing.${change}` : `confirm.${change}`)}
        </button>
      </div>
    </div>
  )
}
