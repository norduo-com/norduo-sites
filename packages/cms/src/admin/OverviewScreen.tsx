import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { type CmsConfig, NEW_ITEM, PAGES_SCREEN, SUBSCRIPTION_SCREEN } from '../define'
import { collectionLabelKey, pageLabelKey, shortcutLabelKey, singletonLabelKey } from '../labels'
import type { Overview } from '../server'
import type { Welcome } from '../subscription'
import type { AdminApi } from './api'
import { formatMoment } from './dates'
import { Icon } from './Icon'
import { Loading } from './Loading'
import { StatusTag } from './Notices'
import { PageHead } from './PageHead'
import { screenIcon } from './screenIcon'

type Edit = Overview['recent'][number]

const TWO_COLUMNS = 'lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]'

/** Greeting key for an hour of the day (0–23). */
export function greetingFor(hour: number): 'morning' | 'day' | 'evening' {
  if (hour >= 5 && hour < 12) return 'morning'
  if (hour >= 12 && hour < 18) return 'day'
  return 'evening'
}

/** The site lock is on: visitors see the site's closed page. */
function LockedBanner() {
  const { t } = useTranslation('vefstjorn')
  return (
    <div role="status" className="vs-banner vs-banner-danger">
      <Icon name="lock" />
      <p className="flex flex-col">
        <strong>{t('overview.locked.title')}</strong>
        <span>{t('overview.locked.text')}</span>
      </p>
    </div>
  )
}

/** Greets someone invited on their first visit, and sends a client with no card to Áskrift. */
function WelcomeBanner({ welcome, base }: { welcome: Welcome; base: string }) {
  const { t } = useTranslation('vefstjorn')
  const first = welcome.name?.trim().split(/\s+/)[0]
  return (
    <div role="status" className="vs-banner vs-banner-ok">
      <p>
        <strong>
          {first ? t('overview.welcome.named', { name: first }) : t('overview.welcome.unnamed')}
        </strong>{' '}
        {t(welcome.needsCard ? 'overview.welcome.card' : 'overview.welcome.edit')}
      </p>
      {welcome.needsCard && (
        <a href={`${base}/${SUBSCRIPTION_SCREEN}`} className="vs-btn">
          {t('overview.welcome.addCard')}
        </a>
      )}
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
  welcome,
}: {
  api: AdminApi
  config: CmsConfig
  base: string
  welcome?: Welcome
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

  // Beside each other only when there are both latest edits and shortcuts to show.
  const twoColumns = !loadError && shortcuts.length > 0

  const shortcutIcon = (to: string) => {
    const [screen = '', sub] = to.split('/')
    return sub === NEW_ITEM ? 'plus' : screenIcon(config, screen)
  }

  return (
    <div className="max-w-6xl flex flex-col gap-grid">
      <PageHead
        heading={hour === null ? t('nav.overview') : t(`overview.greeting.${greetingFor(hour)}`)}
        sub={config.site.name}
      />

      {welcome && <WelcomeBanner welcome={welcome} base={base} />}

      {overview?.locked && <LockedBanner />}

      {loadError && <p role="alert">{t('errors.loadFailed')}</p>}
      {!overview && !loadError && <Loading />}
      {overview && (
        <section aria-labelledby="counts-heading">
          <h2 id="counts-heading" className="sr-only">
            {t('overview.content')}
          </h2>
          <ul className="vs-stats">
            {Object.entries(overview.counts).map(([type, n]) => (
              <li key={type}>
                <a href={`${base}/${type}`} className="vs-stat">
                  <span aria-hidden="true" className="vs-stat-n" data-n={n.published} />
                  <span className="font-medium">{t(collectionLabelKey(type), { ns: 'cms' })}</span>
                  <span className="vs-help">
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
      )}

      <div className={`grid items-start gap-grid ${twoColumns ? TWO_COLUMNS : ''}`}>
        {overview && (
          <section aria-labelledby="recent-heading" className="vs-card">
            <h2 id="recent-heading">{t('overview.recent')}</h2>
            {overview.recent.length === 0 ? (
              <p className="vs-sub">{t('overview.noEdits')}</p>
            ) : (
              <ul className="vs-rows">
                {overview.recent.map((edit) => {
                  const [name, where] = namesOf(edit)
                  return (
                    <li key={`${edit.type}/${edit.slug}`}>
                      <a href={linkOf(edit)} className="vs-row">
                        <span className="min-w-0 flex flex-col">
                          <span className="font-medium">{name}</span>
                          <span className="vs-help">
                            {[where, formatMoment(t, edit.updatedAt)].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        <StatusTag status={edit.status} />
                      </a>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        )}

        {shortcuts.length > 0 && (
          <div className={`vs-card ${twoColumns ? 'lg:col-start-2 lg:row-start-1' : ''}`}>
            <h2>{t('overview.shortcuts')}</h2>
            <nav aria-label={t('overview.shortcuts')}>
              <ul className="gap-2 flex flex-col">
                {shortcuts.map((s) => (
                  <li key={s.name}>
                    <a href={`${base}/${s.to}`} className="vs-shortcut">
                      <span className="vs-shortcut-icon">
                        <Icon name={shortcutIcon(s.to)} size={18} />
                      </span>
                      {t(shortcutLabelKey(s.name), { ns: 'cms' })}
                      <Icon name="right" size={16} />
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
        )}
      </div>
    </div>
  )
}
