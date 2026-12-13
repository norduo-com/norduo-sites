import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { type CmsConfig, PAGES_SCREEN } from '../define'
import { collectionLabelKey, pageLabelKey, shortcutLabelKey, singletonLabelKey } from '../labels'
import type { Overview } from '../server'
import type { AdminApi } from './api'

type Edit = Overview['recent'][number]

/** Greeting key for an hour of the day (0–23). */
export function greetingFor(hour: number): 'morning' | 'day' | 'evening' {
  if (hour >= 5 && hour < 12) return 'morning'
  if (hour >= 12 && hour < 18) return 'day'
  return 'evening'
}

const editedAt = new Intl.DateTimeFormat('is-IS', {
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
})

/** The site lock is on: visitors see the site's closed page. */
function LockedBanner() {
  const { t } = useTranslation('vefstjorn')
  return (
    <div role="status" className="gap-3 bg-red-100 px-5 py-4 text-red-800 flex rounded-card">
      <svg
        width={22}
        height={22}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
        className="mt-0.5 shrink-0"
      >
        <rect x="5" y="11" width="14" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      </svg>
      <p className="flex flex-col">
        <strong>{t('overview.locked.title')}</strong>
        <span>{t('overview.locked.text')}</span>
      </p>
    </div>
  )
}

/**
 * Yfirlit, Vefstjórn's start screen: a greeting, the latest edits across the site, Birt and
 * Drög per collection, and the site's shortcuts.
 */
export function OverviewScreen({
  api,
  config,
  base,
}: {
  api: AdminApi
  config: CmsConfig
  base: string
}) {
  const { t } = useTranslation(['vefstjorn', 'cms'])
  const [overview, setOverview] = useState<Overview | null>(null)
  const [loadError, setLoadError] = useState(false)
  // The editor's own clock, read in the browser so the server's time zone never shows.
  const [hour, setHour] = useState<number | null>(null)

  useEffect(() => {
    let live = true
    const done = (o: Overview | null) => {
      if (!live) return
      setHour(new Date().getHours())
      if (o) setOverview(o)
      else setLoadError(true)
    }
    api.overview().then(done, () => {
      done(null)
    })
    return () => {
      live = false
    }
  }, [api])

  const singletons = config.singletons ?? {}
  const shortcuts = config.admin?.shortcuts ?? []

  const linkOf = ({ type, slug }: Edit) =>
    type === PAGES_SCREEN
      ? `${base}/${PAGES_SCREEN}/${slug}`
      : Object.hasOwn(config.collections, type)
        ? `${base}/${type}/${encodeURIComponent(slug)}`
        : singletons[type]?.showUnder === PAGES_SCREEN
          ? `${base}/${PAGES_SCREEN}/${type}`
          : `${base}/${type}`

  /** The edit's own name, and where it lives (the collection, Síður og textar, …). */
  const namesOf = ({ type, slug, title }: Edit): [string, string] =>
    type === PAGES_SCREEN
      ? [t(pageLabelKey(slug), { ns: 'cms' }), t('nav.pages')]
      : Object.hasOwn(config.collections, type)
        ? [title ?? t('list.untitled'), t(collectionLabelKey(type), { ns: 'cms' })]
        : [
            t(singletonLabelKey(type), { ns: 'cms' }),
            singletons[type]?.showUnder === PAGES_SCREEN ? t('nav.pages') : '',
          ]

  return (
    <div className="max-w-4xl gap-8 flex flex-col">
      <header>
        <h1 className="text-3xl">
          {hour === null ? t('nav.overview') : t(`overview.greeting.${greetingFor(hour)}`)}
        </h1>
        <p className="mt-1 text-neutral-500">{config.site.name}</p>
      </header>

      {shortcuts.length > 0 && (
        <nav aria-label={t('overview.shortcuts')}>
          <ul className="gap-2 flex flex-wrap">
            {shortcuts.map((s) => (
              <li key={s.name}>
                <a
                  href={`${base}/${s.to}`}
                  className="rounded-lg bg-neutral-900 px-3 py-1.5 text-white inline-block"
                >
                  {t(shortcutLabelKey(s.name), { ns: 'cms' })}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}

      {overview?.locked && <LockedBanner />}

      {loadError && <p role="alert">{t('errors.loadFailed')}</p>}
      {!overview && !loadError && <p>{t('list.loading')}</p>}
      {overview && (
        <div className="gap-6 lg:grid-cols-[2fr_1fr] grid">
          <section aria-labelledby="recent-heading" className="gap-3 flex flex-col">
            <h2 id="recent-heading" className="text-xl">
              {t('overview.recent')}
            </h2>
            {overview.recent.length === 0 ? (
              <p className="text-neutral-500">{t('overview.noEdits')}</p>
            ) : (
              <ul className="gap-1 flex flex-col">
                {overview.recent.map((edit) => {
                  const [name, where] = namesOf(edit)
                  return (
                    <li key={`${edit.type}/${edit.slug}`}>
                      <a
                        href={linkOf(edit)}
                        className="gap-3 rounded-lg bg-white px-3 py-2 hover:bg-neutral-50 flex items-center justify-between"
                      >
                        <span className="flex flex-col">
                          <span>{name}</span>
                          <span className="text-sm text-neutral-500">
                            {[where, editedAt.format(edit.updatedAt)].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        {edit.status === 'draft' && (
                          <span className="bg-neutral-200 px-2 text-sm text-neutral-700 rounded-full">
                            {t('status.draft')}
                          </span>
                        )}
                      </a>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>

          <section aria-labelledby="counts-heading" className="gap-3 flex flex-col">
            <h2 id="counts-heading" className="text-xl">
              {t('overview.content')}
            </h2>
            <ul className="gap-1 flex flex-col">
              {Object.entries(overview.counts).map(([type, n]) => (
                <li key={type}>
                  <a
                    href={`${base}/${type}`}
                    className="gap-3 rounded-lg bg-white px-3 py-2 hover:bg-neutral-50 flex items-center justify-between"
                  >
                    <span>{t(collectionLabelKey(type), { ns: 'cms' })}</span>
                    <span className="text-sm text-neutral-600">
                      {t('overview.published', { n: n.published })}
                      {config.collections[type]?.drafts && (
                        <> · {t('overview.drafts', { n: n.draft })}</>
                      )}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  )
}
