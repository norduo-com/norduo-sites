import { pagePath } from '@norduo/cms'
import { getPage, mediaByIds } from '@norduo/cms/server'
import { useTranslation } from 'react-i18next'
import { data } from 'react-router'

import { Icon } from '~/components/Icon'
import { PageHeader } from '~/components/PageHeader'
import { Photo } from '~/components/Photo'
import { cloudflare } from '~/context'
import { localeOf, useLocale } from '~/locale'

import cms from '../../cms.config'
import type { Route } from './+types/not-found'

export function meta() {
  return [{ title: `404 · ${cms.site.name}` }, { name: 'robots', content: 'noindex' }]
}

/**
 * Any path that isn't a page: Síða fannst ekki (404) from Vefstjórn, with the 404 status.
 * `hideCta` tells the footer to leave out its quote box.
 */
export async function loader({ context, request }: Route.LoaderArgs) {
  const { env } = context.get(cloudflare)
  const page = await getPage(env.DB, cms, 'notFound', { locale: localeOf(request) })
  const media = page?.image
    ? (await mediaByIds(env.DB, [page.image.mediaId])).get(page.image.mediaId)
    : undefined
  const header = page && {
    eyebrow: page.eyebrow,
    heading: page.heading ?? page.title,
    lead: page.lead,
    imageNote: page.imageNote,
  }
  return data({ header, photo: media ?? null, hideCta: true }, { status: 404 })
}

export default function NotFound({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation('site')
  const locale = useLocale()
  const { header, photo } = loaderData
  const eyebrow = header?.eyebrow ?? t('errors.notFoundEyebrow')
  return (
    <>
      <PageHeader>
        <div className="gap-x-12 gap-y-5 flex flex-wrap items-end justify-between px-in pt-s2 pb-s2">
          <div className="gap-4 max-w-xl flex flex-col">
            <p className="eyebrow text-acc">{eyebrow}</p>
            <h1 className="text-[clamp(40px,5vw,72px)] leading-[1.05] wrap-anywhere hyphens-auto">
              {header?.heading ?? t('errors.notFoundHeading')}
            </h1>
            <p className="lead text-white/80">{header?.lead ?? t('errors.notFoundLead')}</p>
            <div className="gap-2.5 flex flex-wrap">
              <a href={pagePath(cms, 'home', locale) ?? '/'} className="btn btn-acc">
                {t('errors.notFoundHome')}
              </a>
              <a href={pagePath(cms, 'projects', locale) ?? '/'} className="btn btn-line">
                {t('errors.notFoundProjects')} <Icon name="arrow" />
              </a>
            </div>
          </div>
        </div>
        {photo && (
          <figure className="dogfig">
            <Photo media={photo} sizes="100vw" />
            <figcaption>
              <b>{eyebrow}</b>
              {header?.imageNote ?? t('errors.notFoundNote')}
            </figcaption>
          </figure>
        )}
      </PageHeader>
      <main id="main" />
    </>
  )
}
