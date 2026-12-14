import { pagePath } from '@norduo/cms'
import { getPage, getSingleton, listPublished, mediaByIds } from '@norduo/cms/server'
import { useTranslation } from 'react-i18next'

import { loadBlocks } from '~/blocks.server'
import { Blocks } from '~/components/Blocks'
import { PageHeader } from '~/components/PageHeader'
import { ServiceList, type ServiceView } from '~/components/ServiceList'
import { cloudflare } from '~/context'
import { localeOf } from '~/locale'
import { breadcrumbs, pageLabel, pageMeta } from '~/page-meta'
import { filterServices } from '~/project-filters'
import { isInSeason, orderBySeason, seasonOf } from '~/seasons'
import { headTags } from '~/seo'
import { clean, ldJson, serviceNodes } from '~/structured-data'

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
  const [page, services, projects, settings] = await Promise.all([
    getPage(env.DB, cms, 'services', { locale }),
    listPublished(env.DB, cms, 'services', {
      fields: ['name', 'description', 'items', 'seasons', 'image', 'dark', 'showProjects'],
      locale,
    }),
    listPublished(env.DB, cms, 'projects', { fields: ['services'], locale }),
    getSingleton(env.DB, cms, 'settings', { locale, fields: ['company', 'serviceArea'] }),
  ])
  const [media, blocks] = await Promise.all([
    mediaByIds(
      env.DB,
      services.flatMap((s) => (s.data.image ? [s.data.image.mediaId] : [])),
    ),
    loadBlocks(env.DB, page?.blocks, { locale }),
  ])
  // "Sjá verkefni" opens Verkefni filtered to the service, so only a service that page lists as
  // a filter has it (the same rule as Verkefni, or the link would lead to a 404).
  const linked = new Set(filterServices(services, projects).map((s) => s.slug))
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
    projectsHref: linked.has(slug) ? `${projectsPath}/thjonusta/${slug}` : null,
  }))
  const path = pagePath(cms, 'services', locale) ?? '/'
  const head = [
    ...headTags(pageMeta('services', page, locale), url),
    ...breadcrumbs(url.origin, locale, [{ name: pageLabel('services', page, locale), path }]),
    ...ldJson(
      serviceNodes({
        origin: url.origin,
        path,
        homePath: pagePath(cms, 'home', locale) ?? '/',
        providerName: clean(settings?.company) ?? cms.site.name,
        area: settings?.serviceArea,
        services: services.map(({ slug, data }) => ({
          slug,
          name: data.name,
          description: data.description,
          items: data.items?.map((i) => i.item),
        })),
      }),
    ),
  ]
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
    blocks,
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
