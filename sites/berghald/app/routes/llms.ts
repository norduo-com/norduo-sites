import { pagePath, pagePaths } from '@norduo/cms'
import { getPage, listPublished, pageHeaders } from '@norduo/cms/server'

import { readBusiness } from '~/business'
import { cloudflare } from '~/context'
import { type LlmsLocale, llmsText } from '~/llms'
import { pageLabel, pageMeta, serviceProjectsMeta } from '~/page-meta'
import { filterServices } from '~/project-filters'
import { QUOTE_ANCHOR } from '~/shell'
import { clean } from '~/structured-data'

import cms from '../../cms.config'
import type { Route } from './+types/llms'

/** Pages that are not for visitors from a search: the same ones the sitemap leaves out. */
const LEFT_OUT = ['thankYou']

/**
 * `/llms.txt`: what the company does, where it works, how to get a quote and a link to every
 * public page, in Icelandic and then English. Made from the same content as the pages, and
 * cached at the edge like them (workers/cache.ts).
 */
export async function loader({ context, request }: Route.LoaderArgs) {
  const { env } = context.get(cloudflare)
  const origin = new URL(request.url).origin

  const read = async (locale: string) => {
    const [headers, home, services, projects, settings] = await Promise.all([
      pageHeaders(env.DB, cms, ['title', 'lead', 'seo'], { locale }),
      getPage(env.DB, cms, 'home', { locale }),
      listPublished(env.DB, cms, 'services', {
        fields: ['name', 'homeText', 'description', 'showProjects'],
        locale,
      }),
      listPublished(env.DB, cms, 'projects', { fields: ['title', 'summary', 'services'], locale }),
      readBusiness(env.DB, locale),
    ])
    const servicesPath = pagePath(cms, 'services', locale) ?? '/'
    const projectsPath = pagePath(cms, 'projects', locale) ?? '/'
    const hasQuoteForm = home?.blocks?.some((b) => b.type === 'quoteForm') ?? false
    const homePath = pagePath(cms, 'home', locale) ?? '/'
    const section: LlmsLocale = {
      locale,
      services: services.map((s) => ({
        label: s.data.name,
        url: `${origin}${servicesPath}#${s.slug}`,
        note: clean(s.data.description) ?? clean(s.data.homeText),
      })),
      projects: [
        ...projects.map((p) => ({
          label: p.data.title,
          url: `${origin}${projectsPath}/${p.slug}`,
          note: p.data.summary,
        })),
        ...filterServices(services, projects).map((s) => ({
          label: s.data.name,
          url: `${origin}${projectsPath}/thjonusta/${s.slug}`,
          note: serviceProjectsMeta(s.data.name ?? '', locale).description ?? undefined,
        })),
      ],
      pages: pagePaths(cms).flatMap(({ name, paths }) => {
        const path = paths[locale]
        if (path === undefined || LEFT_OUT.includes(name)) return []
        const header = headers[name] ?? null
        return [
          {
            label: pageLabel(name as keyof typeof cms.pages, header, locale),
            url: origin + path,
            note: pageMeta(name as keyof typeof cms.pages, header, locale).description ?? undefined,
          },
        ]
      }),
      contact: {
        phone: settings?.phone,
        email: settings?.email,
        area: settings?.serviceArea,
        hours: settings?.openingHours,
        quoteUrl: hasQuoteForm ? `${origin}${homePath}#${QUOTE_ANCHOR}` : undefined,
      },
    }
    return {
      section,
      name: clean(settings?.company),
      summary: pageMeta('home', home, locale).description,
    }
  }

  const reads = await Promise.all(cms.site.locales.map(read))
  const text = llmsText({
    name: reads.find((r) => r.name)?.name ?? cms.site.name,
    summaries: reads.map((r) => r.summary),
    locales: reads.map((r) => r.section),
  })
  return new Response(text, { headers: { 'content-type': 'text/plain; charset=utf-8' } })
}
