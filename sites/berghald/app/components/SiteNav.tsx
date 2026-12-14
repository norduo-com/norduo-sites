import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'

import { useShell } from '~/shell'

import { HomeLogo } from './HomeLogo'
import { LanguageSwitch } from './LanguageSwitch'
import { SiteMenu } from './SiteMenu'

/**
 * The menu at the top of every page's header box: logo, page links, the language switch and
 * "Fáðu tilboð". Up to 1100 px wide the links fold into a full-screen menu (SiteMenu).
 */
export function SiteNav() {
  const { t } = useTranslation('site')
  const shell = useShell()
  const { pathname } = useLocation()
  const links = shell.menu.map((l) => (
    <a
      key={l.name}
      href={l.href}
      aria-current={shell.current(l.href) ? 'page' : undefined}
      className="py-1.5 decoration-1 underline-offset-8 hover:underline aria-[current=page]:underline"
    >
      {l.label}
    </a>
  ))
  return (
    <nav
      aria-label={t('nav.main')}
      className="gap-6 pt-6 relative z-10 flex items-center justify-between px-in"
    >
      <HomeLogo />
      <div className="gap-9 hidden min-[1101px]:flex">{links}</div>
      <div className="gap-3 flex items-center">
        <LanguageSwitch />
        <a href={shell.quote} className="btn btn-acc btn-sm max-md:hidden">
          {t('nav.quote')}
        </a>
        {/* A new page starts with the menu closed. */}
        <SiteMenu key={pathname} />
      </div>
    </nav>
  )
}
