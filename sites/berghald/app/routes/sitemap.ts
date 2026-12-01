import { pagePath, sitemapXml } from '@norduo/cms'
import { listPublished } from '@norduo/cms/server'

import { cloudflare } from '~/context'

import cms from '../../cms.config'
import type { Route } from './+types/sitemap'

/** Every page and published project in Icelandic and English, with `xhtml:link` alternates. */
export async function loader({ context, request }: Route.LoaderArgs) {
  const { env } = context.get(cloudflare)
  const projects = await listPublished(env.DB, cms, 'projects', { fields: [] })
  const base = pagePath(cms, 'projects', cms.site.defaultLocale) ?? '/'
  const xml = sitemapXml(cms, new URL(request.url).origin, {
    exclude: ['thankYou'],
    extraPaths: projects.map((p) => `${base}/${p.slug}`),
  })
  return new Response(xml, { headers: { 'content-type': 'application/xml; charset=utf-8' } })
}
