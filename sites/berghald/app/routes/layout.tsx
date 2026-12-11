import { getSingleton, listPublished, pageHeaders } from '@norduo/cms/server'
import { useTranslation } from 'react-i18next'
import { Outlet } from 'react-router'

import { CallButton } from '~/components/CallButton'
import { CookieConsent } from '~/components/CookieConsent'
import { Footer } from '~/components/Footer'
import { PageMotion } from '~/components/PageMotion'
import { cloudflare } from '~/context'
import { localeOf } from '~/locale'
import { useShell } from '~/shell'

import cms from '../../cms.config'
import type { Route } from './+types/layout'

/**
 * The public site's shell around every page: the menu labels (each page's `title`), the
 * footer and the contact details. Each page draws its own header box with the menu in it.
 */
export async function loader({ context, request }: Route.LoaderArgs) {
  const { env } = context.get(cloudflare)
  const locale = localeOf(request)
  const [headers, footer, settings, services] = await Promise.all([
    pageHeaders(env.DB, cms, ['title'], { locale }),
    getSingleton(env.DB, cms, 'footer', { locale }),
    getSingleton(env.DB, cms, 'settings', {
      locale,
      fields: ['company', 'kennitala', 'phone', 'email', 'contactName', 'social'],
    }),
    // What the quote form lets a visitor pick, and the extra questions each one asks.
    listPublished(env.DB, cms, 'services', { fields: ['name', 'questions'], locale }),
  ])
  const titles: Partial<Record<string, string>> = {}
  for (const [name, header] of Object.entries(headers)) {
    if (typeof header?.title === 'string') titles[name] = header.title
  }
  const quote = {
    // The site key is public; the secret stays on the server.
    siteKey: env.TURNSTILE_SITE_KEY,
    services: services.map((s) => ({
      slug: s.slug,
      name: s.data.name ?? s.slug,
      questions: s.data.questions,
    })),
  }
  // Public ID; the analytics script only loads in the browser after the visitor accepts.
  return { titles, footer, settings, quote, analyticsId: env.GA_MEASUREMENT_ID }
}

export default function SiteLayout() {
  const { t } = useTranslation('site')
  const { settings, quote } = useShell()
  const phone = settings?.phone
  return (
    <>
      <a
        href="#main"
        className="focus:top-4 focus:left-4 focus:bg-white focus:px-5 focus:py-3 sr-only focus:not-sr-only focus:fixed focus:z-50 focus:rounded-full"
      >
        {t('nav.skip')}
      </a>
      <Outlet />
      <Footer />
      {phone && <CallButton phone={phone} quote={quote} />}
      <CookieConsent />
      <PageMotion />
    </>
  )
}
