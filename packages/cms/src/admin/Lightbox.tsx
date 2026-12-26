import { type ReactNode, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { imageUrl } from '../media'
import { Icon } from './Icon'

export interface LightboxImage {
  /** The photo's master id; it is shown at the largest width the site serves. */
  mediaId: string
  alt: string
}

/** A swipe shorter than this (px) is a tap or a scroll, not a step. */
const SWIPE = 50

/**
 * A photo at full size over the page, with Escape, the close button or a tap outside to close,
 * and arrows (keys, buttons or a swipe) to step through `images`. Render it only while open.
 */
export function Lightbox({
  images,
  index,
  onIndex,
  onClose,
}: {
  images: LightboxImage[]
  index: number
  onIndex: (index: number) => void
  onClose: () => void
}) {
  const { t } = useTranslation('vefstjorn')
  const dialog = useRef<HTMLDialogElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const touchX = useRef<number | null>(null)
  const image = images[index]

  // A modal dialog traps focus and closes on Escape; put focus back where it was afterwards.
  useEffect(() => {
    const el = dialog.current
    const before = document.activeElement
    if (el && !el.open) el.showModal()
    return () => {
      if (before instanceof HTMLElement) before.focus()
    }
  }, [])

  // On the document, not the dialog: a button that just went disabled (the last photo's
  // "next") drops focus to the page, and the keys must still work.
  const count = images.length
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const next = index + (e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0)
      if (next !== index && next >= 0 && next < count) onIndex(next)
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
    }
  }, [index, count, onIndex])

  if (!image) return null
  const step = (by: number) => {
    const next = index + by
    if (next >= 0 && next < count) onIndex(next)
  }

  return (
    // Arrow keys, Escape and the buttons cover the keyboard; the click and touch
    // handlers are shortcuts for a tap outside the photo and a swipe.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={dialog}
      className="vs-lightbox"
      aria-label={t('lightbox.title')}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget || e.target === stage.current) onClose()
      }}
      onTouchStart={(e) => {
        touchX.current = e.touches[0]?.clientX ?? null
      }}
      onTouchEnd={(e) => {
        const from = touchX.current
        const to = e.changedTouches[0]?.clientX
        touchX.current = null
        if (from === null || to === undefined) return
        if (to - from > SWIPE) step(-1)
        else if (from - to > SWIPE) step(1)
      }}
    >
      <div ref={stage} className="vs-lightbox-stage">
        <img
          key={image.mediaId}
          src={imageUrl(image.mediaId, 1920)}
          alt={image.alt}
          className="vs-lightbox-img"
        />
      </div>
      <button
        type="button"
        className="vs-lightbox-btn vs-lightbox-close"
        aria-label={t('lightbox.close')}
        onClick={onClose}
      >
        <Icon name="close" />
      </button>
      {images.length > 1 && (
        <>
          <button
            type="button"
            className="vs-lightbox-btn vs-lightbox-prev"
            aria-label={t('lightbox.previous')}
            disabled={index === 0}
            onClick={() => {
              step(-1)
            }}
          >
            <Icon name="left" />
          </button>
          <button
            type="button"
            className="vs-lightbox-btn vs-lightbox-next"
            aria-label={t('lightbox.next')}
            disabled={index === images.length - 1}
            onClick={() => {
              step(1)
            }}
          >
            <Icon name="right" />
          </button>
          <p aria-live="polite" className="vs-lightbox-count">
            {t('lightbox.position', { n: index + 1, count: images.length })}
          </p>
        </>
      )}
    </dialog>
  )
}

/** Wraps a thumbnail so it opens the lightbox: one control, named for what it does. */
export function ZoomButton({
  label,
  className,
  onClick,
  children,
}: {
  label: string
  className?: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      className={`vs-zoom ${className ?? ''}`.trim()}
      onClick={onClick}
    >
      {children}
    </button>
  )
}
