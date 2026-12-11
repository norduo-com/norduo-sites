import { galleryCover, pagePath, switchLocalePath } from '@norduo/cms'
import { listPublished, mediaByIds } from '@norduo/cms/server'

import { blockMediaIds, renderBlocks } from '~/components/Blocks'
import {
  entryOf,
  type Need,
  type RenderedBlock,
  type StoredBlock,
} from '~/components/blocks/registry'
import { HOME_PROJECTS } from '~/content'
import { isInSeason, orderBySeason, seasonOf } from '~/seasons'

import cms from '../cms.config'

/**
 * A page's blocks, ready for `<Blocks>`: reads what they show from elsewhere (the services,
 * projects, team and equipment, only for the types the page has), their photos and the links
 * in the locale being shown. Every page calls this, so a block draws the same wherever an
 * editor puts it.
 *
 * Team phone numbers are only included when "Sýna símanúmer á vefnum" is on, so a hidden
 * one never reaches the browser.
 */
export async function loadBlocks(
  db: D1Database,
  blocks: readonly StoredBlock[] = [],
  { locale }: { locale: string },
): Promise<RenderedBlock[]> {
  const needs = new Set<Need>(
    blocks.flatMap((b) => (Object.hasOwn(cms.blocks, b.type) ? (entryOf(b.type).needs ?? []) : [])),
  )
  // The edge cache key includes the season, so this order is fresh when it changes.
  const season = seasonOf(new Date())
  const [services, projects, team, equipment] = await Promise.all([
    needs.has('services')
      ? listPublished(db, cms, 'services', {
          fields: ['name', 'homeText', 'image', 'homeImage', 'seasons', 'showOnHome'],
          locale,
        })
      : [],
    needs.has('projects')
      ? listPublished(db, cms, 'projects', {
          fields: ['title', 'summary', 'services', 'photos', 'showOnHome'],
          locale,
        })
      : [],
    needs.has('team')
      ? listPublished(db, cms, 'team', {
          fields: ['name', 'role', 'phone', 'showPhone', 'photo'],
          locale,
        })
      : [],
    needs.has('equipment')
      ? listPublished(db, cms, 'equipment', { fields: ['name', 'description', 'photo'], locale })
      : [],
  ])

  // A selected field comes back from SQLite's json_extract, which turns true into 1: test
  // toggles for truthiness, never `=== true`.
  const homeServices = orderBySeason(
    services.filter((s) => s.data.showOnHome).map((s) => ({ ...s, ...s.data })),
    season,
  )
  const homeProjects = projects.filter((p) => p.data.showOnHome).slice(0, HOME_PROJECTS)
  const covers = homeProjects.map((p) => galleryCover(p.data.photos))

  const media = await mediaByIds(db, [
    ...blockMediaIds(cms.blocks, blocks),
    ...homeServices.flatMap((s) => {
      const image = s.homeImage ?? s.image
      return image ? [image.mediaId] : []
    }),
    ...covers.flatMap((c) => (c ? [c.mediaId] : [])),
    ...team.flatMap((m) => (m.data.photo ? [m.data.photo.mediaId] : [])),
    ...equipment.flatMap((m) => (m.data.photo ? [m.data.photo.mediaId] : [])),
  ])
  const photo = (image?: { mediaId: string } | null) =>
    image ? (media.get(image.mediaId) ?? null) : null

  const paths = {
    services: pagePath(cms, 'services', locale) ?? '/',
    projects: pagePath(cms, 'projects', locale) ?? '/',
  }
  const serviceNames = new Map(services.map((s) => [s.slug, s.data.name ?? '']))

  return renderBlocks(blocks, {
    marks: cms.blocks.text.fields.body.marks,
    media,
    // Links in blocks are written in Icelandic; /um-okkur becomes /en/about in English.
    href: (link) => (link.startsWith('/') ? switchLocalePath(cms, link, locale) : link),
    paths,
    services: homeServices.map((s) => {
      const image = s.homeImage ?? s.image
      return {
        slug: s.slug,
        name: s.name ?? '',
        text: s.homeText,
        image: photo(image),
        alt: image?.alt,
        href: `${paths.services}#${s.slug}`,
        season: isInSeason(s.seasons, season) ? season : undefined,
      }
    }),
    projects: homeProjects.map(({ slug, data }, i) => {
      const cover = covers[i]
      return {
        slug,
        title: data.title ?? '',
        summary: data.summary,
        image: photo(cover),
        alt: cover?.alt,
        services: (data.services ?? []).flatMap((s) => serviceNames.get(s) ?? []),
        items: data.photos?.length ?? 0,
        href: `${paths.projects}/${slug}`,
      }
    }),
    team: team.flatMap(({ slug, data }) =>
      data.name
        ? [
            {
              slug,
              name: data.name,
              ...(data.role ? { role: data.role } : {}),
              ...(data.showPhone && data.phone ? { phone: data.phone } : {}),
              photo: photo(data.photo),
            },
          ]
        : [],
    ),
    equipment: equipment.flatMap(({ slug, data }) =>
      data.name
        ? [
            {
              slug,
              name: data.name,
              ...(data.description ? { description: data.description } : {}),
              photo: photo(data.photo),
            },
          ]
        : [],
    ),
  })
}
