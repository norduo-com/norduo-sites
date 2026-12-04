import { pagePath } from '@norduo/cms'
import { getPage } from '@norduo/cms/server'
import { useTranslation } from 'react-i18next'
import { data } from 'react-router'

import { PageHeader } from '~/components/PageHeader'
import { cloudflare } from '~/context'
import { localeOf, useLocale } from '~/locale'

import cms from '../../cms.config'
import type { Route } from './+types/not-found'

export function meta() {
  return [{ title: `404 · ${cms.site.name}` }, { name: 'robots', content: 'noindex' }]
}

/** Any path that isn't a page: Síða fannst ekki (404) from Vefstjórn, with the 404 status. */
export async function loader({ context, request }: Route.LoaderArgs) {
  const { env } = context.get(cloudflare)
  const page = await getPage(env.DB, cms, 'notFound', { locale: localeOf(request) })
  const header = page && {
    eyebrow: page.eyebrow,
    heading: page.heading ?? page.title,
    lead: page.lead,
  }
  return data({ header }, { status: 404 })
}

export default function NotFound({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation('site')
  const locale = useLocale()
  const { header } = loaderData
  return (
    <>
      <PageHeader
        eyebrow={header?.eyebrow ?? t('errors.notFoundEyebrow')}
        heading={header?.heading ?? t('errors.notFoundHeading')}
        lead={header?.lead ?? t('errors.notFoundLead')}
      />
      <main id="main" className="px-g pt-s2">
        <a href={pagePath(cms, 'home', locale)} className="btn btn-dark">
          {t('errors.home')}
        </a>
      </main>
    </>
  )
}
