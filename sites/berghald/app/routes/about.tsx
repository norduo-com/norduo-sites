import { pagePath, switchLocalePath } from '@norduo/cms'
import { getPage } from '@norduo/cms/server'
import { useTranslation } from 'react-i18next'

import { AboutBlocks, loadAboutBlocks } from '~/components/AboutBlocks'
import { PageHeader } from '~/components/PageHeader'
import { cloudflare } from '~/context'
import { localeOf } from '~/locale'
import { breadcrumbs, pageLabel, pageMeta } from '~/page-meta'
import { headTags } from '~/seo'

import cms from '../../cms.config'
import type { Route } from './+types/about'

export function meta({ loaderData }: Route.MetaArgs) {
  return loaderData.head
}

/** Um okkur: header and SEO from Vefstjórn, then its blocks (story, values, team, equipment). */
export async function loader({ context, request }: Route.LoaderArgs) {
  const { env } = context.get(cloudflare)
  const locale = localeOf(request)
  const page = await getPage(env.DB, cms, 'about', { locale })
  const url = new URL(request.url)
  const head = [
    ...headTags(pageMeta('about', page, locale), url),
    ...breadcrumbs(url.origin, locale, [
      {
        name: pageLabel('about', page, locale),
        path: pagePath(cms, 'about', locale) ?? '/',
      },
    ]),
  ]
  // Only the header goes to the browser, not the whole page.
  const header = page && {
    title: page.title,
    eyebrow: page.eyebrow,
    heading: page.heading,
    lead: page.lead,
  }
  const blocks = await loadAboutBlocks(
    env.DB,
    page?.blocks,
    locale,
    cms.blocks.text.fields.body.marks,
    (link) => (link.startsWith('/') ? switchLocalePath(cms, link, locale) : link),
  )
  return { head, header, blocks }
}

export default function About({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation('site')
  const { header, blocks } = loaderData
  return (
    <>
      <PageHeader
        eyebrow={header?.eyebrow}
        heading={header?.heading ?? header?.title ?? t('pages.about')}
        lead={header?.lead}
      />
      <main id="main" className="wrap flex flex-col gap-s pt-s2">
        <AboutBlocks blocks={blocks} />
      </main>
    </>
  )
}
