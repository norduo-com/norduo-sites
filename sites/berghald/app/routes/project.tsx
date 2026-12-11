import {
  galleryCover,
  type GalleryItem,
  imageUrl,
  pagePath,
  parseVideoLink,
  richTextToHtml,
  seoMeta,
  videoEmbedUrl,
  videoUrl,
} from '@norduo/cms'
import { listPublished, mediaByIds, pageHeaders, shareImagePath } from '@norduo/cms/server'
import type { CSSProperties, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { PageHeader } from '~/components/PageHeader'
import { Photo } from '~/components/Photo'
import { cloudflare } from '~/context'
import { localeOf } from '~/locale'
import { notFound } from '~/not-found'
import { breadcrumbs, pageLabel, projectMeta } from '~/page-meta'
import { previewOf } from '~/preview'
import { headTags } from '~/seo'
import { shareSpec } from '~/share-spec'
import { ldJson, projectNode } from '~/structured-data'

import cms from '../../cms.config'
import type { Route } from './+types/project'

export function meta({ loaderData }: Route.MetaArgs) {
  return loaderData.head
}

type Media = Awaited<ReturnType<typeof mediaByIds>>

/**
 * A gallery item as the browser needs it: photos and posters with their media, videos as URLs,
 * and `ratio` (width ÷ height) for the shape of its tile.
 */
type Item = { ratio: number } & (
  | { kind: 'image'; media: NonNullable<ReturnType<Media['get']>>; alt?: string | undefined }
  | { kind: 'video'; src: string; poster: string | null }
  | { kind: 'embed'; src: string; title: string }
)

const WIDE = 16 / 9

/** A site path as a full address, or undefined when there is no path. */
const absolute = (origin: string, path: string | null | undefined) =>
  path ? origin + path : undefined

/** The shape of a photo or poster, or `fallback` when its size isn't known. */
const ratioOf = (m: ReturnType<Media['get']>, fallback: number) =>
  m && m.width > 0 && m.height > 0 ? m.width / m.height : fallback

function itemsOf(gallery: readonly GalleryItem[], media: Media): Item[] {
  return gallery.flatMap((item): Item[] => {
    if (item.kind === 'image') {
      const m = media.get(item.mediaId)
      return m ? [{ kind: 'image', media: m, alt: item.alt, ratio: ratioOf(m, 4 / 3) }] : []
    }
    if (item.kind === 'video') {
      // #t=0.1 makes Safari draw a frame of a video that hasn't played.
      const poster = item.poster ? imageUrl(item.poster.mediaId, 960) : null
      // The poster is a still from the video, so it has the video's shape.
      const ratio = ratioOf(item.poster ? media.get(item.poster.mediaId) : undefined, WIDE)
      return [{ kind: 'video', src: `${videoUrl(item.mediaId)}#t=0.1`, poster, ratio }]
    }
    const link = parseVideoLink(item.url)
    return link
      ? [{ kind: 'embed', src: videoEmbedUrl(link), title: item.alt ?? '', ratio: WIDE }]
      : []
  })
}

const mediaIdsOf = (gallery: readonly GalleryItem[]) =>
  gallery.flatMap((i) => {
    if (i.kind === 'image') return [i.mediaId]
    return i.kind === 'video' && i.poster ? [i.poster.mediaId] : []
  })

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { env } = context.get(cloudflare)
  const url = new URL(request.url)
  const locale = localeOf(request)
  const preview = await previewOf(request, env, 'projects', params.slug)
  const [[project], all, services, headers] = await Promise.all([
    listPublished(env.DB, cms, 'projects', {
      slug: params.slug,
      preview,
      locale,
      fields: ['title', 'summary', 'body', 'services', 'photos', 'workPeriod', 'year', 'seo'],
    }),
    listPublished(env.DB, cms, 'projects', { fields: ['title'], locale }),
    listPublished(env.DB, cms, 'services', { fields: ['name', 'showProjects'], locale }),
    pageHeaders(env.DB, cms, ['title'], { locale }),
  ])
  if (!project) notFound()

  const base = pagePath(cms, 'projects', locale) ?? '/'
  const gallery = project.data.photos ?? []
  const media = await mediaByIds(env.DB, mediaIdsOf(gallery))
  const cover = galleryCover(gallery)
  const coverPath = cover ? imageUrl(cover.mediaId, 1440) : undefined
  const title = project.data.title ?? ''
  const seo = projectMeta(
    seoMeta(cms.collections.projects.fields.seo, project.data, { siteName: cms.site.name }),
    title,
    locale,
  )
  // Without an editor's pick: the image made at publish, else the cover itself.
  const made = seo.image
    ? null
    : await shareImagePath(
        env,
        cms,
        shareSpec,
        { type: 'projects', slug: params.slug, locale },
        project.data,
      )
  const head = [
    ...headTags(
      { ...seo, image: seo.image ?? (!made && cover ? { mediaId: cover.mediaId } : null) },
      url,
      made,
    ),
    ...breadcrumbs(url.origin, locale, [
      { name: pageLabel('projects', headers.projects, locale), path: base },
      { name: title, path: `${base}/${params.slug}` },
    ]),
    ...ldJson(
      projectNode({
        origin: url.origin,
        locale,
        path: `${base}/${params.slug}`,
        homePath: pagePath(cms, 'home', locale) ?? '/',
        name: title,
        description: seo.description ?? undefined,
        image: absolute(
          url.origin,
          seo.image ? imageUrl(seo.image.mediaId, 1440) : (made ?? coverPath),
        ),
        year: project.data.year,
        services: services
          .filter((s) => project.data.services?.includes(s.slug))
          .map((s) => s.data.name ?? ''),
        providerName: cms.site.name,
      }),
    ),
  ]

  const at = all.findIndex((p) => p.slug === params.slug)
  const near = (p: (typeof all)[number] | undefined) =>
    p && { title: p.data.title ?? '', href: `${base}/${p.slug}` }
  return {
    head,
    all: base,
    title,
    summary: project.data.summary,
    html: richTextToHtml(project.data.body ?? [], {}),
    items: itemsOf(gallery, media),
    workPeriod: project.data.workPeriod,
    year: project.data.year,
    services: services
      .filter((s) => s.data.showProjects && project.data.services?.includes(s.slug))
      .map((s) => ({ name: s.data.name ?? '', href: `${base}/thjonusta/${s.slug}` })),
    prev: near(all[at - 1]),
    next: near(all[at + 1]),
  }
}

export default function Project({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation('site')
  const { workPeriod, year, services, items, prev, next } = loaderData
  const month = (n: number) => t(`projects.months.${String(n)}`)
  const facts: { label: string; value: ReactNode }[] = [
    ...(services.length === 0
      ? []
      : [
          {
            label: t('projects.services'),
            value: (
              <ul className="gap-x-4 flex flex-wrap">
                {services.map((s) => (
                  <li key={s.href}>
                    <a href={s.href} className="underline underline-offset-4">
                      {s.name}
                    </a>
                  </li>
                ))}
              </ul>
            ),
          },
        ]),
    ...(workPeriod
      ? [
          {
            label: t('projects.period'),
            value: `${month(workPeriod.from)} – ${month(workPeriod.to)}`,
          },
        ]
      : []),
    ...(year ? [{ label: t('projects.year'), value: String(year) }] : []),
  ]

  return (
    <>
      <PageHeader
        eyebrow={t('pages.projects')}
        heading={loaderData.title}
        lead={loaderData.summary}
      />
      <main id="main" className="wrap flex flex-col gap-s2 pt-s2">
        <p>
          <a href={loaderData.all} className="underline underline-offset-4">
            ← {t('projects.back')}
          </a>
        </p>
        <div className="md:grid-cols-[1fr_2fr] grid gap-s2">
          {facts.length > 0 && (
            <dl className="bg-card gap-4 flex flex-col self-start rounded-card p-tp">
              {facts.map((f) => (
                <div key={f.label}>
                  <dt className="eyebrow text-muted">{f.label}</dt>
                  <dd className="mt-1">{f.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {loaderData.html && (
            <div
              className="max-w-prose gap-4 md:col-start-2 flex flex-col"
              // richTextToHtml escapes every value, so this is never raw editor markup.
              dangerouslySetInnerHTML={{ __html: loaderData.html }}
            />
          )}
        </div>
        {items.length > 0 && (
          <section aria-label={t('projects.gallery')}>
            <ul className="gallery">
              {items.map((item, i) => (
                <li
                  key={`${item.kind}-${String(i)}`}
                  style={{ '--r': item.ratio } as CSSProperties}
                >
                  {item.kind === 'image' && (
                    <Photo
                      media={item.media}
                      alt={item.alt}
                      sizes={`(min-width: 768px) ${String(Math.round(item.ratio * 420))}px, 100vw`}
                      className="object-cover"
                    />
                  )}
                  {item.kind === 'video' && (
                    // Footage of finished jobs, with no speech to caption.
                    // eslint-disable-next-line jsx-a11y/media-has-caption
                    <video
                      controls
                      playsInline
                      preload="metadata"
                      src={item.src}
                      poster={item.poster ?? undefined}
                      aria-label={t('projects.video')}
                      className="bg-ink object-contain"
                    />
                  )}
                  {item.kind === 'embed' && (
                    <iframe
                      src={item.src}
                      title={item.title || t('projects.video')}
                      loading="lazy"
                      allow="fullscreen; picture-in-picture"
                      allowFullScreen
                    />
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
        {(prev ?? next) && (
          <nav className="gap-4 flex justify-between">
            {prev ? (
              <a href={prev.href} rel="prev" className="underline underline-offset-4">
                ← {t('projects.prev')}: {prev.title}
              </a>
            ) : (
              <span />
            )}
            {next && (
              <a href={next.href} rel="next" className="text-right underline underline-offset-4">
                {t('projects.next')}: {next.title} →
              </a>
            )}
          </nav>
        )}
      </main>
    </>
  )
}
