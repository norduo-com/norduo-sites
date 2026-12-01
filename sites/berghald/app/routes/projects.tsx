import { galleryCover, pagePath, seoMeta } from '@norduo/cms'
import { getPage, listPublished, mediaByIds } from '@norduo/cms/server'
import { useTranslation } from 'react-i18next'

import { Blocks, renderBlocks } from '~/components/Blocks'
import { PageHeader } from '~/components/PageHeader'
import { Photo } from '~/components/Photo'
import { cloudflare } from '~/context'
import { localeOf } from '~/locale'
import { notFound } from '~/not-found'
import { headTags } from '~/seo'

import cms from '../../cms.config'
import type { Route } from './+types/projects'

export function meta({ loaderData }: Route.MetaArgs) {
  return loaderData.head
}

/**
 * The project list and, at `/verkefni/thjonusta/<service>`, the same list for one service.
 * The filters are the services with "Sjá verkefni" on and at least one published project.
 */
export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { env } = context.get(cloudflare)
  const url = new URL(request.url)
  const locale = localeOf(request)
  const [page, projects, services] = await Promise.all([
    getPage(env.DB, cms, 'projects', { locale }),
    listPublished(env.DB, cms, 'projects', {
      fields: ['title', 'summary', 'services', 'photos'],
      locale,
    }),
    listPublished(env.DB, cms, 'services', { fields: ['name', 'showProjects'], locale }),
  ])
  const base = pagePath(cms, 'projects', locale) ?? '/'

  const filters = services
    .filter((s) => s.data.showProjects && projects.some((p) => p.data.services?.includes(s.slug)))
    .map((s) => ({ slug: s.slug, name: s.data.name ?? '', href: `${base}/thjonusta/${s.slug}` }))
  const active = params.service
  if (active !== undefined && !filters.some((f) => f.slug === active)) {
    notFound()
  }

  const shown = projects.filter((p) => active === undefined || p.data.services?.includes(active))
  const covers = shown.map((p) => galleryCover(p.data.photos))
  const media = await mediaByIds(
    env.DB,
    covers.flatMap((c) => (c ? [c.mediaId] : [])),
  )
  const cards = shown.map((p, i) => {
    const cover = covers[i]
    return {
      slug: p.slug,
      href: `${base}/${p.slug}`,
      title: p.data.title ?? '',
      summary: p.data.summary,
      photo: (cover && media.get(cover.mediaId)) ?? null,
      alt: cover?.alt,
    }
  })

  const head = headTags(
    seoMeta(cms.pages.projects.seo, page ?? {}, { siteName: cms.site.name }),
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
    // Before the page is first saved it has no blocks to place the list in, so it shows alone.
    unsaved: !page,
    blocks: renderBlocks(page?.blocks, cms.blocks.text.fields.body.marks),
    all: base,
    active,
    filters,
    cards,
  }
}

export default function Projects({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation('site')
  const { header, filters, cards, active } = loaderData
  const list = (
    <section data-block="projectList" className="flex flex-col gap-s2">
      {filters.length > 0 && (
        <nav aria-label={t('projects.filter')}>
          <ul className="gap-3 flex flex-wrap">
            {[{ slug: undefined, name: t('projects.all'), href: loaderData.all }, ...filters].map(
              (f) => (
                <li key={f.slug ?? 'all'}>
                  <a
                    href={f.href}
                    aria-current={f.slug === active ? 'page' : undefined}
                    className="border-line bg-card px-5 py-2.5 hover:border-ink aria-[current=page]:border-ink aria-[current=page]:bg-ink aria-[current=page]:text-white inline-flex rounded-full border"
                  >
                    {f.name}
                  </a>
                </li>
              ),
            )}
          </ul>
        </nav>
      )}
      {cards.length === 0 ? (
        <p>{t('projects.empty')}</p>
      ) : (
        <ul className="md:grid-cols-2 lg:grid-cols-3 grid gap-grid">
          {cards.map((c) => (
            <li key={c.slug}>
              <a
                href={c.href}
                className="bg-card hover:-translate-y-1 flex h-full flex-col rounded-card p-cp transition-transform"
              >
                {c.photo && (
                  <Photo
                    media={c.photo}
                    alt={c.alt ?? ''}
                    sizes="(min-width: 1024px) 33vw, (min-width: 768px) 50vw, 100vw"
                    className="mb-4 aspect-4/3 w-full rounded-img object-cover"
                  />
                )}
                <h2 className="text-xl">{c.title}</h2>
                {c.summary && <p className="mt-2 text-muted">{c.summary}</p>}
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
  return (
    <>
      <PageHeader
        eyebrow={header?.eyebrow}
        heading={header?.heading ?? header?.title ?? t('pages.projects')}
        lead={header?.lead}
      />
      <main id="main" className="flex flex-col gap-s px-g pt-s2">
        <Blocks blocks={loaderData.blocks} slots={{ projectList: list }} />
        {loaderData.unsaved && list}
      </main>
    </>
  )
}
