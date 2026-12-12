import { useTranslation } from 'react-i18next'

import type { Badge, BadgeTone } from '../define'
import { Icon } from './Icon'

const TONES: Record<BadgeTone, string> = {
  neutral: 'vs-badge',
  info: 'vs-badge vs-badge-info',
  success: 'vs-badge vs-badge-ok',
  warning: 'vs-badge vs-badge-warn',
}

/** Drög or Birt. */
export function StatusTag({ status }: { status: 'draft' | 'published' }) {
  const { t } = useTranslation('vefstjorn')
  return (
    <span className={TONES[status === 'published' ? 'success' : 'warning']}>
      {t(`status.${status}`)}
    </span>
  )
}

/** A list row's tags from the collection's `list.badge` hook. */
export function Badges({ badges }: { badges: readonly Badge[] }) {
  const { t } = useTranslation('cms')
  if (badges.length === 0) return null
  return (
    <span className="gap-1 flex flex-wrap">
      {badges.map((b) => (
        <span key={b.label} className={TONES[b.tone ?? 'neutral']}>
          {t(b.label)}
        </span>
      ))}
    </span>
  )
}

/** The collection's `list.notice` banner, then its `warnings`. Keys are in the `cms` namespace. */
export function ListMessages({
  notice,
  warnings,
}: {
  notice?: string | null
  warnings: readonly string[]
}) {
  const { t } = useTranslation(['cms', 'vefstjorn'])
  return (
    <>
      {notice && (
        <p className="vs-banner">
          <Icon name="info" />
          {t(notice)}
        </p>
      )}
      {warnings.length > 0 && (
        <ul aria-label={t('vefstjorn:warnings.label')} className="gap-2 flex flex-col">
          {warnings.map((w) => (
            <li key={w} className="vs-banner vs-banner-warn">
              <Icon name="info" />
              {t(w)}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

/** The side card from a `note: true` in the config: what can't be changed here, and why. */
export function Note({ text }: { text: string }) {
  const { t } = useTranslation('vefstjorn')
  return (
    <aside aria-label={t('note.label')} className="vs-card">
      <div className="gap-3 flex items-start">
        <span className="vs-shortcut-icon bg-vs-bg">
          <Icon name="lock" size={18} />
        </span>
        <div>
          <h2 className="text-base">{t('note.label')}</h2>
          <p className="vs-sub">{text}</p>
        </div>
      </div>
    </aside>
  )
}
