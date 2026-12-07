import { imageUrl, localeAlternates, localeOfPath, type SeoMeta } from '@norduo/cms'
import type { MetaDescriptor } from 'react-router'

import cms from '../cms.config'

const OG_LOCALE: Record<string, string> = { is: 'is_IS', en: 'en_GB' }

/**
 * `<head>` tags for a page from `seoMeta()` (called with the site name, so the title matches
 * Vefstjórn's Google preview) and the page's URL: a self canonical, and `hreflang` links to
 * the page in every locale plus `x-default` pointing at Icelandic. The query is left out.
 * `shareImage` is a site path used for `og:image` when the editor picked none.
 */
export function headTags(meta: SeoMeta, url: URL, shareImage?: string | null): MetaDescriptor[] {
  const tags: MetaDescriptor[] = []
  if (meta.title) tags.push({ title: meta.title }, { property: 'og:title', content: meta.title })
  if (meta.description) {
    tags.push(
      { name: 'description', content: meta.description },
      { property: 'og:description', content: meta.description },
    )
  }
  // The editor's own pick wins; else the image made at publish (or whatever the page falls back to).
  const image = meta.image ? imageUrl(meta.image.mediaId, 1440) : shareImage
  if (image) tags.push({ property: 'og:image', content: `${url.origin}${image}` })
  // The made image is always 1200 × 630, so scrapers needn't fetch it to lay out the card.
  if (!meta.image && shareImage) {
    tags.push(
      { property: 'og:image:width', content: '1200' },
      { property: 'og:image:height', content: '630' },
    )
  }

  const locale = localeOfPath(cms, url.pathname)
  const alternates = localeAlternates(cms, url.pathname)
  const self = alternates.find((a) => a.locale === locale)?.path ?? url.pathname
  const fallback = alternates.find((a) => a.locale === cms.site.defaultLocale)?.path ?? self
  tags.push(
    { tagName: 'link', rel: 'canonical', href: url.origin + self },
    { property: 'og:url', content: url.origin + self },
    { property: 'og:locale', content: OG_LOCALE[locale] ?? locale },
    ...alternates.map((a) => ({
      tagName: 'link' as const,
      rel: 'alternate',
      hrefLang: a.locale,
      href: url.origin + a.path,
    })),
    { tagName: 'link', rel: 'alternate', hrefLang: 'x-default', href: url.origin + fallback },
  )
  return tags
}
