/* The pieces several screens are made of. */
import type { AttentionItem, ClientRow, ClientStatus } from '@norduo/billing/admin'
import type { TFunction } from 'i18next'
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { cardExpiry, dayOf, oneFullStop } from './format'

const TONES: Record<ClientStatus, 'r' | 'o' | 'g' | 'i' | ''> = {
  locked: 'r',
  ended: 'g',
  unpaid: 'o',
  cancelled: 'o',
  failed: 'r',
  processing: 'i',
  noCard: 'o',
  paused: 'g',
  active: '',
}

export function StatusPill({ row }: { row: ClientRow }) {
  const { t } = useTranslation()
  return (
    <span className={`pill ${TONES[row.status]}`}>
      {t(`status.${row.status}`, { tries: row.failedTries })}
    </span>
  )
}

export function Tile({
  tone = '',
  title,
  action,
  children,
}: {
  tone?: 'r' | 'g' | 'i' | ''
  title: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <div className={`tile ${tone}`}>
      <span>
        <b>{title}</b>
        {children}
      </span>
      {action}
    </div>
  )
}

/** What a thing to act on is called, and the sentence about it. */
export function attentionText(t: TFunction, item: AttentionItem) {
  const said = describe(t, item)
  return { ...said, text: oneFullStop(said.text) }
}

function describe(t: TFunction, item: AttentionItem) {
  switch (item.kind) {
    case 'locked':
      return {
        tone: 'r' as const,
        title: t('attention.locked'),
        text: item.byHand
          ? t('attention.lockedByHand', { date: dayOf(t, item.lockedOn) })
          : t('attention.lockedOwing', { date: dayOf(t, item.failedSince ?? item.lockedOn) }),
      }
    case 'failed':
      return {
        tone: 'r' as const,
        title: t('attention.failed', { tries: item.tries }),
        text: item.nextTryOn
          ? t('attention.failedNext', {
              date: dayOf(t, item.nextTryOn),
              lock: dayOf(t, item.lockOn),
            })
          : t('attention.failedLast', { lock: dayOf(t, item.lockOn) }),
      }
    case 'noCard':
      return {
        tone: '' as const,
        title: t('attention.noCard'),
        text: t(item.invited ? 'attention.noCardInvited' : 'attention.noCardText'),
      }
    case 'expiring':
      return {
        tone: '' as const,
        title: t(item.expired ? 'attention.expired' : 'attention.expiring'),
        text: t('attention.expiringText', {
          brand: item.brand,
          last4: item.last4,
          expiry: cardExpiry(t, item),
        }),
      }
  }
}

/** A page's heading and the sentence under it. */
export function Hero({ title, lead }: { title: string; lead: string }) {
  return (
    <div>
      <h1>{title}</h1>
      <p className="lead">{lead}</p>
    </div>
  )
}

export function Loading() {
  const { t } = useTranslation()
  return (
    <section className="card" role="status">
      <p className="sub">{t('loading')}</p>
    </section>
  )
}

/** A whole page that can't be shown, saying why, with one way on. */
export function Problem({
  title,
  text,
  children,
}: {
  title: string
  text: string
  children: ReactNode
}) {
  return (
    <section className="card" role="alert">
      <h2>{title}</h2>
      <p>{text}</p>
      <div className="row">{children}</div>
    </section>
  )
}

export function Failed({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation()
  return (
    <Problem title={t('error.title')} text={t('error.text')}>
      <button type="button" className="btn" onClick={onRetry}>
        {t('error.retry')}
      </button>
    </Problem>
  )
}

/** A modal dialog. Escape leaves it, except while what it asked for is under way. */
export function Dialog({
  title,
  busy,
  onClose,
  children,
}: {
  title: string
  busy: boolean
  onClose: () => void
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  // Closed before it leaves the page, so the focus goes back where it came from.
  useLayoutEffect(() => {
    const shown = dialog.current
    shown?.showModal()
    return () => {
      shown?.close()
    }
  }, [])
  return (
    <dialog
      ref={dialog}
      className="dlg"
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onClose()
      }}
    >
      <h2 id={heading}>{title}</h2>
      {children}
    </dialog>
  )
}

/** Shown over whatever was there: nothing more can be read until the page is loaded again. */
export function ExpiredDialog() {
  const { t } = useTranslation()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  return (
    <dialog
      ref={dialog}
      className="dlg"
      role="alertdialog"
      aria-labelledby="expired-title"
      // Escape would leave a page that can't load anything.
      onCancel={(event) => {
        event.preventDefault()
      }}
    >
      <div className="gap-4 flex flex-col">
        <h2 id="expired-title">{t('expired.title')}</h2>
        <p>{t('expired.text')}</p>
        <div className="flex justify-end">
          <button
            type="button"
            className="btn"
            // A full load, so that Access takes over and asks for the sign-in.
            onClick={() => {
              window.location.reload()
            }}
          >
            {t('expired.action')}
          </button>
        </div>
      </div>
    </dialog>
  )
}
