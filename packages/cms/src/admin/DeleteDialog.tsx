import { useEffect, useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { Icon } from './Icon'

/**
 * A click on the backdrop reaches the dialog itself, as one on its padding does, so only the
 * position tells them apart.
 */
function isOutside(el: Element, { clientX, clientY }: MouseEvent) {
  const box = el.getBoundingClientRect()
  return clientX < box.left || clientX > box.right || clientY < box.top || clientY > box.bottom
}

/**
 * Asks before an item is deleted for good, over the page. Render it only while it is open.
 * `details` are sentences about what goes with it, each its own line. Escape and a click
 * outside it cancel.
 */
export function DeleteDialog({
  heading,
  title,
  details,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  /** The question, naming the kind of item. */
  heading: string
  /** The item's name. */
  title: string
  details: string[]
  /** The button that deletes. */
  confirmLabel: string
  onConfirm: () => void
  onCancel: () => void
}) {
  const { t } = useTranslation('vefstjorn')
  const dialog = useRef<HTMLDialogElement>(null)
  const headingId = useId()
  const textId = useId()
  // A drag that starts inside and ends on the backdrop is not a click outside.
  const pressedOutside = useRef(false)

  // A modal dialog traps focus and closes on Escape; put focus back where it was afterwards.
  useEffect(() => {
    const el = dialog.current
    const before = document.activeElement
    if (el && !el.open) el.showModal()
    return () => {
      if (before instanceof HTMLElement) before.focus()
    }
  }, [])

  // Listeners, not props: the dialog is not a control, and the keyboard has Escape.
  useEffect(() => {
    const el = dialog.current
    if (!el) return
    const press = (e: MouseEvent) => {
      pressedOutside.current = e.target === el && isOutside(el, e)
    }
    const click = (e: MouseEvent) => {
      if (pressedOutside.current && e.target === el && isOutside(el, e)) onCancel()
    }
    el.addEventListener('mousedown', press)
    el.addEventListener('click', click)
    return () => {
      el.removeEventListener('mousedown', press)
      el.removeEventListener('click', click)
    }
  }, [onCancel])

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
      <h2 id={headingId}>{heading}</h2>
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
          {confirmLabel}
        </button>
      </div>
    </dialog>
  )
}
