import { useTranslation } from 'react-i18next'

import { useShell } from '~/shell'

/** The wordmark that links home, in the header and in the menu. */
export function HomeLogo() {
  const { t } = useTranslation('site')
  const { home } = useShell()
  return (
    <a href={home} aria-label={t('nav.home')} className="min-w-0 shrink">
      <img
        src="/logo_w.png"
        alt="Berghald"
        width="174"
        height="26"
        className="h-auto w-[174px] max-w-full"
      />
    </a>
  )
}
