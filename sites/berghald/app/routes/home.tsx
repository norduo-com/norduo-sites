import { galleryCover, pagePath, switchLocalePath } from '@norduo/cms'
import { getPage, listPublished, mediaByIds } from '@norduo/cms/server'
import { useTranslation } from 'react-i18next'

import { businessFor, readBusiness } from '~/business'
import { blockMediaIds, Blocks, renderBlocks } from '~/components/Blocks'
import type { ProjectCard } from '~/components/blocks/RecentProjects'
import type { ServiceCard } from '~/components/blocks/ServicesCarousel'
import { Hero } from '~/components/Hero'
import { Photo } from '~/components/Photo'
import { HOME_PROJECTS } from '~/content'
import { cloudflare } from '~/context'
import { localeOf } from '~/locale'
import { pageMeta } from '~/page-meta'
import { isInSeason, orderBySeason, seasonOf } from '~/seasons'
import { headTags } from '~/seo'
import { ldJson } from '~/structured-data'

import cms from '../../cms.config'
import type { Route } from './+types/home'

export function meta({ loaderData }: Route.MetaArgs) {
  return loaderData.head
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const { env } = context.get(cloudflare)
  const locale = localeOf(request)
  // The edge cache key includes the season, so this order is fresh when it changes.
  const season = seasonOf(new Date())
  const [page, services, projects, items, settings] = await Promise.all([
    getPage(env.DB, cms, 'home', { locale }),
    listPublished(env.DB, cms, 'services', {
      fields: ['name', 'homeText', 'image', 'homeImage', 'seasons', 'showOnHome'],
      locale,
    }),
    listPublished(env.DB, cms, 'projects', {
      fields: ['title', 'summary', 'services', 'photos', 'showOnHome'],
      locale,
    }),
    listPublished(env.DB, cms, 'equipment', { fields: ['name', 'description', 'photo'], locale }),
    readBusiness(env.DB, locale),
  ])

  // A selected field comes back from SQLite's json_extract, which turns true into 1: test
  // toggles for truthiness, never `=== true`.
  const homeServices = orderBySeason(
    services.filter((s) => s.data.showOnHome).map((s) => ({ ...s, ...s.data })),
    season,
  )
  const homeProjects = projects.filter((p) => p.data.showOnHome).slice(0, HOME_PROJECTS)
  const covers = homeProjects.map((p) => galleryCover(p.data.photos))

  const media = await mediaByIds(env.DB, [
    ...items.flatMap((i) => (i.data.photo ? [i.data.photo.mediaId] : [])),
    ...homeServices.flatMap((s) => {
      const image = s.homeImage ?? s.image
      return image ? [image.mediaId] : []
    }),
    ...covers.flatMap((c) => (c ? [c.mediaId] : [])),
    ...blockMediaIds(cms.blocks, page?.blocks),
  ])

  const paths = {
    services: pagePath(cms, 'services', locale) ?? '/',
    projects: pagePath(cms, 'projects', locale) ?? '/',
  }
  const serviceCards = homeServices.map((s): ServiceCard => {
    const image = s.homeImage ?? s.image
    return {
      slug: s.slug,
      name: s.name ?? '',
      text: s.homeText,
      image: (image && media.get(image.mediaId)) ?? null,
      alt: image?.alt,
      href: `${paths.services}#${s.slug}`,
      season: isInSeason(s.seasons, season) ? season : undefined,
    }
  })
  const serviceNames = new Map(services.map((s) => [s.slug, s.data.name ?? '']))
  const projectCards = homeProjects.map(({ slug, data }, i): ProjectCard => {
    const cover = covers[i]
    return {
      slug,
      title: data.title ?? '',
      summary: data.summary,
      image: (cover && media.get(cover.mediaId)) ?? null,
      alt: cover?.alt,
      services: (data.services ?? []).flatMap((s) => serviceNames.get(s) ?? []),
      items: data.photos?.length ?? 0,
      href: `${paths.projects}/${slug}`,
    }
  })

  const equipment = items.map(({ slug, data: { photo, ...data } }) => ({
    slug,
    data,
    photo: photo ? (media.get(photo.mediaId) ?? null) : null,
  }))
  const url = new URL(request.url)
  const meta = pageMeta('home', page, locale)
  const head = [
    ...headTags(meta, url),
    ...ldJson(
      businessFor(settings, {
        origin: url.origin,
        locale,
        homePath: pagePath(cms, 'home', locale) ?? '/',
        description: meta.description,
        hasQuoteForm: page?.blocks?.some((b) => b.type === 'quoteForm') ?? false,
      }),
    ),
  ]
  // Only the header goes to the browser, not the whole page.
  const header = page && {
    eyebrow: page.eyebrow,
    heading: page.heading,
    lead: page.lead,
    wordsLead: page.wordsLead,
    words: (page.words ?? []).map((w) => w.word),
  }
  return {
    head,
    header,
    blocks: renderBlocks(page?.blocks, cms.blocks.text.fields.body.marks, {
      media,
      services: serviceCards,
      projects: projectCards,
      // Links in blocks are written in Icelandic; /um-okkur becomes /en/about in English.
      href: (link) => (link.startsWith('/') ? switchLocalePath(cms, link, locale) : link),
      paths,
    }),
    equipment,
  }
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation('site')
  const { header } = loaderData
  return (
    <>
      {/* Until the header is filled in in Vefstjórn, the prototype's hero text stands in. */}
      <Hero
        eyebrow={header?.eyebrow ?? t('home.eyebrow')}
        heading={header?.heading ?? t('home.heading')}
        lead={header?.lead}
        wordsLead={header?.wordsLead}
        words={header?.words ?? []}
        phone="691 8944"
      />
      <main id="main" className="scroll-mt-4 wrap flex flex-col gap-s pt-s">
        <Blocks blocks={loaderData.blocks} />
        {loaderData.equipment.length > 0 && (
          <section aria-labelledby="equipment-heading">
            <h2 id="equipment-heading" className="text-3xl">
              {t('equipment.heading')}
            </h2>
            <ul className="md:grid-cols-3 mt-s2 grid gap-grid">
              {loaderData.equipment.map(({ slug, data, photo }) => (
                <li key={slug} className="bg-white rounded-card p-cp">
                  {photo && (
                    <Photo
                      media={photo}
                      sizes="(min-width: 768px) 33vw, 100vw"
                      className="mb-4 aspect-4/3 w-full rounded-img object-cover"
                    />
                  )}
                  <h3 className="text-xl">{data.name}</h3>
                  {data.description && <p className="mt-2 text-neutral-600">{data.description}</p>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
    </>
  )
}
