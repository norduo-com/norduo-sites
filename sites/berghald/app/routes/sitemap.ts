import { pagePath, sitemapXml } from '@norduo/cms'
import { listPublished } from '@norduo/cms/server'

import { cloudflare } from '~/context'
import { filterServices } from '~/project-filters'

import cms from '../../cms.config'
import type { Route } from './+types/sitemap'

/**
 * Every page, published project and service filter of Verkefni in Icelandic and English, with
 * `xhtml:link` alternates.
 */
export async function loader({ context, request }: Route.LoaderArgs) {
  const { env } = context.get(cloudflare)
  const [projects, services] = await Promise.all([
    listPublished(env.DB, cms, 'projects', { fields: ['services'] }),
    listPublished(env.DB, cms, 'services', { fields: ['name', 'showProjects'] }),
  ])
  const base = pagePath(cms, 'projects', cms.site.defaultLocale) ?? '/'
  const xml = sitemapXml(cms, new URL(request.url).origin, {
    exclude: ['thankYou'],
    extraPaths: [
      ...projects.map((p) => `${base}/${p.slug}`),
      ...filterServices(services, projects).map((s) => `${base}/thjonusta/${s.slug}`),
    ],
  })
  return new Response(xml, { headers: { 'content-type': 'application/xml; charset=utf-8' } })
}
