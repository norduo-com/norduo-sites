import { pagePath, seoMeta } from '@norduo/cms'
import { getPage, listPublished, mediaByIds } from '@norduo/cms/server'
import { useTranslation } from 'react-i18next'

import { Blocks, renderBlocks } from '~/components/Blocks'
import { PageHeader } from '~/components/PageHeader'
import { ServiceList, type ServiceView } from '~/components/ServiceList'
import { cloudflare } from '~/context'
import { localeOf } from '~/locale'
import { isInSeason, orderBySeason, seasonOf } from '~/seasons'
import { headTags } from '~/seo'

import cms from '../../cms.config'
import type { Route } from './+types/services'

export function meta({ loaderData }: Route.MetaArgs) {
  return loaderData.head
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const { env } = context.get(cloudflare)
  const url = new URL(request.url)
  const locale = localeOf(request)
  // The cache key holds the season (workers/cache.ts), so the order is never older than it.
  const season = seasonOf(new Date())
  const [page, services, projects] = await Promise.all([
    getPage(env.DB, cms, 'services', { locale }),
    listPublished(env.DB, cms, 'services', {
      fields: ['name', 'description', 'items', 'seasons', 'image', 'dark', 'showProjects'],
      locale,
    }),
    listPublished(env.DB, cms, 'projects', { fields: ['services'], locale }),
  ])
  const media = await mediaByIds(
    env.DB,
    services.flatMap((s) => (s.data.image ? [s.data.image.mediaId] : [])),
  )
  // "Sjá verkefni" opens Verkefni filtered to the service, so only a service with a project has it.
  const withProjects = new Set(projects.flatMap((p) => p.data.services ?? []))
  const projectsPath = pagePath(cms, 'projects', locale) ?? '/'
  const list: ServiceView[] = orderBySeason(services, season).map(({ slug, data }) => ({
    slug,
    name: data.name ?? slug,
    description: data.description,
    items: (data.items ?? []).flatMap((i) => (i.item ? [i.item] : [])),
    photo: data.image ? (media.get(data.image.mediaId) ?? null) : null,
    // SQLite hands a toggle back as 1 or 0 (listPublished reads fields with json_extract).
    dark: Boolean(data.dark),
    season: isInSeason(data.seasons, season) ? season : null,
    projectsHref:
      Boolean(data.showProjects) && withProjects.has(slug)
        ? `${projectsPath}/thjonusta/${slug}`
        : null,
  }))
  const head = headTags(
    seoMeta(cms.pages.services.seo, page ?? {}, { siteName: cms.site.name }),
    url,
  )
  // Only the header goes to the browser, not the whole page.
  const header = page && {
    title: page.title,
    eyebrow: page.eyebrow,
    heading: page.heading,
    lead: page.lead,
  }
  return {
    head,
    header,
    blocks: renderBlocks(page?.blocks, cms.blocks.text.fields.body.marks),
    list,
  }
}

export default function Services({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation('site')
  const { header, blocks, list } = loaderData
  return (
    <>
      <PageHeader
        eyebrow={header?.eyebrow}
        heading={header?.heading ?? header?.title ?? t('pages.services')}
        lead={header?.lead}
      />
      <main id="main" className="wrap flex flex-col gap-s pt-s2">
        <Blocks blocks={blocks} slots={{ serviceList: <ServiceList services={list} /> }} />
      </main>
    </>
  )
}
