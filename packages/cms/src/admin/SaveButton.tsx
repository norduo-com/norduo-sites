import { useTranslation } from 'react-i18next'

/** `saved` lasts until the form is edited again; a failed save goes back to `idle`. */
export type SaveState = 'idle' | 'saving' | 'saved'

/**
 * The submit button of every form that saves. It shows the save itself: a spinner while
 * saving, then green sweeps in and a check is drawn beside "Vistað". All three faces share one
 * grid cell, so the button is as wide as the widest and nothing moves when they change.
 *
 * It doesn't announce anything: a new label on a button isn't reliably read out, so the form
 * says "Vistað" in its own `role="status"` element.
 *
 * While saving it is `aria-disabled` rather than `disabled`, so it keeps focus.
 */
export function SaveButton({
  state,
  label,
  disabled,
  className = '',
  type = 'submit',
  onClick,
  busyLabel,
  doneLabel,
}: {
  state: SaveState
  label: string
  /** Something else in the form is busy. */
  disabled: boolean
  className?: string
  /** `button` for an action that isn't the form's save, e.g. `DeleteButton`. */
  type?: 'submit' | 'button'
  onClick?: () => void
  /** What the button says while it works, and once it is done. Default: saving, saved. */
  busyLabel?: string
  doneLabel?: string
}) {
  const { t } = useTranslation('vefstjorn')
  const saving = state === 'saving'
  return (
    <button
      type={type}
      disabled={disabled && !saving}
      aria-disabled={saving || undefined}
      // Enter in a text field clicks this button too, so this also stops that.
      onClick={(e) => {
        if (saving) e.preventDefault()
        else onClick?.()
      }}
      data-state={state}
      className={`vs-btn vs-save ${className}`}
    >
      <span aria-hidden="true" className="vs-save-fill" />
      <span className="vs-save-faces">
        <span className="vs-save-face vs-save-idle" aria-hidden={state !== 'idle'}>
          {label}
        </span>
        <span className="vs-save-face vs-save-saving" aria-hidden={!saving}>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="vs-save-spinner">
            <circle cx="12" cy="12" r="9.5" pathLength="100" />
          </svg>
          <span className="vs-save-text">{busyLabel ?? t('actions.saving')}</span>
        </span>
        <span className="vs-save-face vs-save-saved" aria-hidden={state !== 'saved'}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle className="vs-save-disc" cx="12" cy="12" r="11" />
            <path className="vs-save-check" pathLength="100" d="M7.5 12.5l3 3 6-6.5" />
          </svg>
          {doneLabel ?? t('editor.saved')}
        </span>
      </span>
    </button>
  )
}

/**
 * Eyða: the save button's animation in the delete colours (a red outline that sweeps to red).
 * `saving` is the delete running and `saved` it done.
 */
export function DeleteButton({
  state,
  disabled,
  onClick,
  className = '',
}: {
  state: SaveState
  disabled: boolean
  onClick: () => void
  className?: string
}) {
  const { t } = useTranslation('vefstjorn')
  return (
    <SaveButton
      type="button"
      state={state}
      label={t('actions.delete')}
      busyLabel={t('actions.deleting')}
      doneLabel={t('actions.deleted')}
      disabled={disabled}
      onClick={onClick}
      className={`vs-btn-danger vs-save-delete ${className}`}
    />
  )
}
