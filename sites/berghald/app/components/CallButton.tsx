import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'

import { telHref } from '../shell'

/**
 * The bottom bar on mobile: "Hringja" and "Fáðu tilboð". It slides away while the quote form
 * (`#tilbod`) is on screen, so it never covers the form's own button.
 */
export function CallButton({ phone, quote }: { phone: string; quote: string }) {
  const { t } = useTranslation('site')
  const [hidden, setHidden] = useState(false)
  const { pathname } = useLocation()
  useEffect(() => {
    const form = document.getElementById('tilbod')
    if (!form) return
    const seen = new IntersectionObserver(([entry]) => {
      setHidden(entry?.isIntersecting ?? false)
    })
    seen.observe(form)
    return () => {
      seen.disconnect()
      setHidden(false)
    }
  }, [pathname])
  return (
    <div
      // Also slides away while the cookie bar is open (CookieConsent sets data-cookie-bar).
      className={`bg-ink/90 p-2 gap-2 inset-x-3 bottom-3 backdrop-blur-md md:hidden fixed z-50 flex rounded-full transition-transform duration-300 [html[data-cookie-bar]_&]:translate-y-[160%] ${hidden ? 'translate-y-[160%]' : ''}`}
    >
      <a
        href={telHref(phone)}
        aria-label={t('call.label', { phone })}
        className="btn btn-line text-white flex-1"
      >
        {t('call.short')}
      </a>
      <a href={quote} className="btn btn-acc flex-1">
        {t('nav.quote')}
      </a>
    </div>
  )
}
