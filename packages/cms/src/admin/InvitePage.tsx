import { type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { InviteRenewal, InviteView } from '../subscription'

const ADMIN = '/vefstjorn'

/** One card in the middle of the page. `urgent` when the link can't be used as it is. */
function Card({
  title,
  urgent,
  children,
}: {
  title: string
  urgent?: boolean
  children: ReactNode
}) {
  return (
    <div className="vs-gate-card" role={urgent ? 'alert' : 'status'}>
      <h1>{title}</h1>
      {children}
    </div>
  )
}

/** A plain form, so it works without JavaScript; with it, the button can't be pressed twice. */
function AskAgain() {
  const { t } = useTranslation('vefstjorn')
  const [sending, setSending] = useState(false)
  return (
    <form
      method="post"
      className="vs-gate-form"
      onSubmit={() => {
        setSending(true)
      }}
    >
      <button type="submit" className="vs-btn vs-btn-lg" disabled={sending}>
        {t(sending ? 'invite.expired.sending' : 'invite.expired.send')}
      </button>
    </form>
  )
}

/**
 * The page behind an invite link, outside Vefstjórn so it shows before signing in. The dates
 * are written in UTC, which is Iceland's time, so server and browser agree.
 */
export function InvitePage({
  site,
  invite,
  renewal,
}: {
  site: { name: string; url: string }
  /** null when billing couldn't be asked. */
  invite: InviteView | null
  /** What asking for a new link just came to. */
  renewal?: InviteRenewal
}) {
  const { t } = useTranslation('vefstjorn')

  const open = (
    <a href={ADMIN} className="vs-btn vs-btn-lg">
      {t('invite.open')}
    </a>
  )

  const card = () => {
    if (renewal?.state === 'sent') {
      return (
        <Card title={t('invite.sent.title')}>
          <p>{t('invite.sent.text', { email: renewal.email })}</p>
          <p className="vs-gate-note">{t('invite.sent.note')}</p>
        </Card>
      )
    }
    switch (invite?.state) {
      case 'valid': {
        const until = new Date(invite.expiresAt)
        return (
          <Card title={t('invite.valid.title')}>
            <p>
              {t('invite.valid.role', { domain: new URL(site.url).hostname })}{' '}
              <b>{t(`invite.roles.${invite.role}`)}</b>
            </p>
            <div className="vs-gate-box">
              <span className="vs-gate-note">{t('invite.valid.address')}</span>
              <b>{invite.email}</b>
            </div>
            <p className="vs-gate-note">
              {t('invite.valid.next', {
                day: until.getUTCDate(),
                month: t(`months.${String(until.getUTCMonth() + 1)}`),
              })}
            </p>
            {open}
          </Card>
        )
      }
      case 'expired':
        return (
          <Card title={t('invite.expired.title')} urgent>
            <p>{t('invite.expired.text')}</p>
            {(renewal?.state === 'failed' || renewal?.state === 'too_soon') && (
              <p className="vs-gate-problem">{t('invite.expired.failed')}</p>
            )}
            <AskAgain />
            <p className="vs-gate-note">{t('invite.expired.note')}</p>
          </Card>
        )
      case 'withdrawn':
        return (
          <Card title={t('invite.withdrawn.title')} urgent>
            <p>{t('invite.withdrawn.text')}</p>
            <p>{t('invite.withdrawn.note')}</p>
          </Card>
        )
      case 'accepted':
        return (
          <Card title={t('invite.accepted.title')}>
            <p>{t('invite.accepted.text')}</p>
            {open}
          </Card>
        )
      case 'invalid':
        return (
          <Card title={t('invite.invalid.title')} urgent>
            <p>{t('invite.invalid.text')}</p>
          </Card>
        )
      default:
        return (
          <Card title={t('invite.unavailable.title')} urgent>
            <p>{t('invite.unavailable.text')}</p>
          </Card>
        )
    }
  }

  return (
    <main className="vs-gate">
      <p className="vs-gate-kicker">{t('invite.kicker', { site: site.name })}</p>
      {card()}
    </main>
  )
}
