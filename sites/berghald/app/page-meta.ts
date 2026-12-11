import { pagePath, type SeoMeta, seoMeta } from '@norduo/cms'

import cms from '../cms.config'
import { i18nFor } from './i18n'
import { breadcrumbNode, clean, ldJson } from './structured-data'

type PageName = keyof typeof cms.pages

/**
 * Title and description of a page: what the editor wrote in Vefstjórn, else the header's title
 * and lead, else the site's own text for that page (`seo.*` in the `site` namespace). A page
 * not yet saved has a title and description of its own all the same.
 */
export function pageMeta(
  name: PageName,
  header: Record<string, unknown> | null,
  locale: string,
): SeoMeta {
  const i18n = i18nFor(locale)
  // Text still in "[placeholder]" form counts as not written.
  const seo = isRecord(header?.seo) ? header.seo : {}
  const safe = {
    title: clean(header?.title),
    lead: clean(header?.lead),
    seo: { ...seo, title: clean(seo.title), description: clean(seo.description) },
  }
  const meta = seoMeta(cms.pages[name].seo, safe, { siteName: cms.site.name })
  // `seoMeta` gives the bare site name when nothing in the header could make a title.
  const hasTitle = meta.title !== null && meta.title !== cms.site.name
  // The home page's header title is only "Forsíða": without a title of the editor's own it
  // gets a title that says what the company does.
  const title =
    name === 'home'
      ? (safe.seo.title ?? i18n.t('seo.homeTitle'))
      : hasTitle
        ? meta.title
        : `${i18n.t(`pages.${name}`)} – ${cms.site.name}`
  return {
    ...meta,
    title,
    description: clean(meta.description) ?? i18n.t(`seo.description.${name}`),
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** The label of a page: the title written in Vefstjórn, else the site's fixed one. */
export function pageLabel(
  name: PageName,
  header: Record<string, unknown> | null | undefined,
  locale: string,
): string {
  return clean(header?.title) ?? i18nFor(locale).t(`pages.${name}`)
}

/** The breadcrumb trail script for a page: the home page, then each step down to it. */
export function breadcrumbs(
  origin: string,
  locale: string,
  steps: readonly { name?: string | undefined; path: string }[],
) {
  const home = { name: i18nFor(locale).t('pages.home'), path: pagePath(cms, 'home', locale) ?? '/' }
  return ldJson(breadcrumbNode(origin, [home, ...steps]))
}

/** A project's meta with a description of its own even when it has no summary. */
export function projectMeta(seo: SeoMeta, title: string, locale: string): SeoMeta {
  return {
    ...seo,
    description: clean(seo.description) ?? i18nFor(locale).t('seo.project.description', { title }),
  }
}

/** Projects filtered by one service: their own title and description, never the list's. */
export function serviceProjectsMeta(service: string, locale: string): SeoMeta {
  const i18n = i18nFor(locale)
  return {
    keyword: null,
    image: null,
    title: i18n.t('seo.projectsByService.title', { service, site: cms.site.name }),
    description: i18n.t('seo.projectsByService.description', { service }),
  }
}
