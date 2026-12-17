import { useEffect, useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { Icon } from './Icon'

/**
 * Asks before an item is deleted for good, over the page. Render it only while it is open.
 * `details` are sentences about what goes with it, each its own line.
 */
export function DeleteDialog({
  title,
  details,
  onConfirm,
  onCancel,
}: {
  /** The item's name. */
  title: string
  details: string[]
  onConfirm: () => void
  onCancel: () => void
}) {
  const { t } = useTranslation('vefstjorn')
  const dialog = useRef<HTMLDialogElement>(null)
  const headingId = useId()
  const textId = useId()

  // A modal dialog traps focus and closes on Escape; put focus back where it was afterwards.
  useEffect(() => {
    const el = dialog.current
    const before = document.activeElement
    if (el && !el.open) el.showModal()
    return () => {
      if (before instanceof HTMLElement) before.focus()
    }
  }, [])

  return (
    <dialog
      ref={dialog}
      role="alertdialog"
      aria-labelledby={headingId}
      aria-describedby={textId}
      onClose={onCancel}
      className="vs-dialog"
    >
      <span aria-hidden="true" className="vs-dialog-mark">
        <Icon name="warning" size={22} />
      </span>
      <h2 id={headingId}>{t('editor.deleteTitle')}</h2>
      <div id={textId} className="gap-2 flex flex-col">
        <p>{t('editor.deleteBody', { title })}</p>
        {details.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
      <div className="gap-2 flex flex-wrap">
        {/* First in the dialog, so `showModal` puts focus on the safe choice. */}
        <button type="button" onClick={onCancel} className="vs-btn vs-btn-sec vs-btn-lg">
          {t('actions.cancel')}
        </button>
        <button type="button" onClick={onConfirm} className="vs-btn vs-btn-danger-solid vs-btn-lg">
          {t('editor.deleteConfirm')}
        </button>
      </div>
    </dialog>
  )
}
