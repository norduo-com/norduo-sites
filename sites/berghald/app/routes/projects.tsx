import { galleryCover, pagePath } from '@norduo/cms'
import { getPage, listPublished, mediaByIds } from '@norduo/cms/server'
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigation } from 'react-router'

import { loadBlocks } from '~/blocks.server'
import { Blocks, hasBlock } from '~/components/Blocks'
import { Icon } from '~/components/Icon'
import { PageHeader } from '~/components/PageHeader'
import { Photo } from '~/components/Photo'
import { cloudflare } from '~/context'
import { localeOf } from '~/locale'
import { notFound } from '~/not-found'
import { breadcrumbs, pageLabel, pageMeta, serviceProjectsMeta } from '~/page-meta'
import { filterServices } from '~/project-filters'
import { headTags } from '~/seo'
import { ldJson, projectListNode } from '~/structured-data'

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

  const filters = filterServices(services, projects).map((s) => ({
    slug: s.slug,
    name: s.data.name ?? '',
    href: `${base}/thjonusta/${s.slug}`,
  }))
  const active = params.service
  if (active !== undefined && !filters.some((f) => f.slug === active)) {
    notFound()
  }

  const shown = projects.filter((p) => active === undefined || p.data.services?.includes(active))
  const covers = shown.map((p) => galleryCover(p.data.photos))
  const [media, blocks] = await Promise.all([
    mediaByIds(
      env.DB,
      covers.flatMap((c) => (c ? [c.mediaId] : [])),
    ),
    loadBlocks(env.DB, page?.blocks, { locale }),
  ])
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

  // The filtered list is a page of its own: its own title and description, and a trail through
  // the unfiltered one.
  const activeName = filters.find((f) => f.slug === active)?.name
  const listLabel = pageLabel('projects', page, locale)
  const head = [
    ...headTags(
      activeName === undefined
        ? pageMeta('projects', page, locale)
        : serviceProjectsMeta(activeName, locale),
      url,
    ),
    ...breadcrumbs(url.origin, locale, [
      { name: listLabel, path: base },
      ...(activeName === undefined
        ? []
        : [{ name: activeName, path: `${base}/thjonusta/${String(active)}` }]),
    ]),
    ...ldJson(
      projectListNode({
        origin: url.origin,
        projects: cards.map((c) => ({ path: c.href, name: c.title })),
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
    all: base,
    active,
    filters,
    cards,
  }
}

/** Set on a filter link, so the list knows to bring its new cards in. */
interface FilterState {
  filter: true
}

const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)'

/**
 * The list's height when a filter was chosen, and the height of one row of cards. Kept outside
 * the component, so they outlast the route change from "Allt" to a service filter.
 */
const held = { height: 0, row: 0 }

/**
 * After a filter change, the list grows or shrinks smoothly from its old height to its new one,
 * and the cards on screen fade up in turn. Those below the fold are left to the scroll reveal
 * (PageMotion), like on a fresh visit.
 */
function useFilterEntrance(box: RefObject<HTMLDivElement | null>) {
  const location = useLocation()
  useLayoutEffect(() => {
    const el = box.current
    const filtered = (location.state as FilterState | null)?.filter === true
    if (!filtered || !el || held.height === 0) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const height = el.offsetHeight
    if (height !== held.height) {
      // overflow is animated too, so cards don't spill out while the list is shorter.
      el.animate(
        [
          { height: `${String(held.height)}px`, overflow: 'clip' },
          { height: `${String(height)}px`, overflow: 'clip' },
        ],
        { duration: 500, easing: EASE },
      )
    }
    const cards = [...el.querySelectorAll<HTMLElement>(':scope > ul > li')]
    cards
      .filter((c) => c.getBoundingClientRect().top < window.innerHeight)
      .forEach((c, i) =>
        c.animate(
          [
            { opacity: 0, transform: 'translateY(24px)' },
            { opacity: 1, transform: 'none' },
          ],
          { duration: 600, delay: 80 + i * 60, easing: EASE, fill: 'backwards' },
        ),
      )
  }, [location.key, location.state, box])
}

export default function Projects({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation('site')
  const { header, filters, cards } = loaderData
  const navigation = useNavigation()
  const box = useRef<HTMLDivElement>(null)
  const [row, setRow] = useState(held.row)
  useFilterEntrance(box)

  const options = [{ slug: undefined, name: t('projects.all'), href: loaderData.all }, ...filters]
  // While a filter loads, it shows as chosen and the old cards fade back under a spinner.
  const to = navigation.location?.pathname
  const pending = to === undefined ? undefined : options.find((f) => f.href === to)
  const loading = pending !== undefined
  const active = loading ? pending.slug : loaderData.active

  // The height of one row, so the list never gets shorter than that and the content below it
  // doesn't jump while filtering (also when a filter has no projects).
  useEffect(() => {
    const first = box.current?.querySelector('li')
    if (!first) return
    const observer = new ResizeObserver(() => {
      held.row = first.offsetHeight
      setRow(first.offsetHeight)
    })
    observer.observe(first)
    return () => {
      observer.disconnect()
    }
  }, [cards])

  useEffect(() => {
    if (loading && box.current) held.height = box.current.offsetHeight
  }, [loading])

  const list = (
    <section data-block="projectList" className="flex flex-col gap-s2">
      {filters.length > 0 && (
        <nav aria-label={t('projects.filter')} className="gap-4 flex items-center">
          <ul className="gap-3 flex flex-wrap">
            {options.map((f) => (
              <li key={f.slug ?? 'all'}>
                {/* Only the list changes: no full reload, and the page stays where it is. */}
                <Link
                  to={f.href}
                  state={{ filter: true } satisfies FilterState}
                  preventScrollReset
                  aria-current={f.slug === active ? 'page' : undefined}
                  className="fade-fill border-line bg-card px-5 py-2.5 hover:border-ink aria-[current=page]:border-ink aria-[current=page]:bg-ink aria-[current=page]:text-white inline-flex rounded-full border"
                >
                  {f.name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <div ref={box} className="relative" style={row ? { minHeight: row } : undefined}>
        {/* Centred on the cards, and on the screen while the list runs past it. */}
        <div aria-hidden={!loading} className="inset-0 pointer-events-none absolute z-10">
          <div className="sticky top-1/2 flex justify-center" style={{ marginTop: row / 2 }}>
            <span
              role="status"
              aria-label={loading ? t('projects.loading') : undefined}
              className={`bg-white p-3 shadow-lg -translate-y-1/2 rounded-full transition duration-300 ${loading ? 'scale-100 opacity-100 delay-150' : 'scale-75 opacity-0'}`}
            >
              <span className="size-8 animate-spin border-ink block rounded-full border-3 border-t-transparent" />
            </span>
          </div>
        </div>
        {cards.length === 0 ? (
          <p>{t('projects.empty')}</p>
        ) : (
          <ul
            aria-busy={loading}
            className={`md:grid-cols-2 lg:grid-cols-3 grid gap-grid transition duration-300 ${loading ? 'blur-xs scale-99 opacity-30' : ''}`}
          >
            {cards.map((c, i) => (
              <li key={c.slug} data-reveal="up" data-reveal-delay={(i % 3) * 100}>
                {/* Every card is the same height: one line of title and two of summary (cut
                    with an ellipsis), so a filter change only moves whole rows. */}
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
                  <h2 className="text-xl truncate">{c.title}</h2>
                  <p className="project-summary mt-2 text-muted line-clamp-2">{c.summary}</p>
                  <span className="link mt-4">
                    {t('projects.readMore')}
                    <Icon name="arrow" size={16} />
                  </span>
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
  return (
    <>
      <PageHeader
        eyebrow={header?.eyebrow}
        heading={header?.heading ?? header?.title ?? t('pages.projects')}
        lead={header?.lead}
      />
      <main id="main" className="wrap flex flex-col gap-s pt-s2">
        <Blocks blocks={loaderData.blocks} slots={{ projectList: list }} />
        {/* A page not yet saved, or saved without a list block, has no place for the list: it shows alone. */}
        {!hasBlock(loaderData.blocks, 'projectList') && list}
      </main>
    </>
  )
}
