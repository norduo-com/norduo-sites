import { localeOfPath, pagePath, switchLocalePath } from '@norduo/cms'
import { useTranslation } from 'react-i18next'
import { useLocation, useRouteLoaderData } from 'react-router'

import cms from '../cms.config'
import type { loader } from './routes/layout'

type PageName = keyof typeof cms.pages

/** Pages in the main menu and in the footer's legal line, in order (legal ones keep a fixed label). */
export const MENU: readonly PageName[] = ['services', 'projects', 'about']
export const LEGAL: readonly PageName[] = ['privacy', 'cookies']

/** Where the quote form sits on the home page. */
export const QUOTE_ANCHOR = 'tilbod'

/** The other language of each locale, for the language switch. */
const OTHER: Record<string, string> = { is: 'en', en: 'is' }

/** Brand names of the social links; a network without an icon still gets a text link. */
const SOCIAL: Record<string, { label: string; icon?: 'facebook' | 'instagram' }> = {
  facebook: { label: 'Facebook', icon: 'facebook' },
  instagram: { label: 'Instagram', icon: 'instagram' },
  tiktok: { label: 'TikTok' },
  youtube: { label: 'YouTube' },
  linkedin: { label: 'LinkedIn' },
  x: { label: 'X' },
  snapchat: { label: 'Snapchat' },
  pinterest: { label: 'Pinterest' },
}

/** The social links filled in under Stillingar, for the footer and the menu. */
function socialLinks(links: Partial<Record<string, string>>) {
  return Object.entries(SOCIAL).flatMap(([key, net]) => {
    const href = links[key]
    return href ? [{ key, href, ...net }] : []
  })
}

/**
 * What the header and footer need, from the layout route's loader: links to pages in the
 * current locale, labelled with each page's title from Vefstjórn (or a fixed label until the
 * page is saved), and the same address in the other language.
 */
export function useShell() {
  const data = useRouteLoaderData<typeof loader>('routes/layout')
  const { t } = useTranslation('site')
  const { pathname, search } = useLocation()
  const locale = localeOfPath(cms, pathname)
  const link = (name: PageName) => ({
    name,
    href: pagePath(cms, name, locale) ?? '/',
    label: data?.titles[name] ?? t(`pages.${name}`),
  })
  const home = pagePath(cms, 'home', locale) ?? '/'
  const other = OTHER[locale] ?? cms.site.defaultLocale
  return {
    locale,
    home,
    quote: `${home}#${QUOTE_ANCHOR}`,
    menu: MENU.map(link),
    legal: LEGAL.map((name) => ({ ...link(name), label: t(`pages.${name}`) })),
    /** The current page in the other language, query string kept (the hash isn't sent to SSR). */
    switchTo: { locale: other, href: switchLocalePath(cms, pathname + search, other) },
    footer: data?.footer ?? null,
    settings: data?.settings ?? null,
    social: socialLinks(data?.settings?.social ?? {}),
    /** Google Analytics measurement ID (public); undefined: analytics is off. */
    analyticsId: data?.analyticsId,
    /** Which menu entry the current path sits under, if any. */
    current: (href: string) => pathname === href || pathname.startsWith(`${href}/`),
  }
}

/** "691 8944" → "tel:+3546918944"; a number with its own country code keeps it. */
export function telHref(phone: string) {
  const digits = phone.replace(/\D/g, '')
  return phone.trim().startsWith('+') ? `tel:+${digits}` : `tel:+354${digits}`
}
