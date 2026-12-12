import type { MetaDescriptor } from 'react-router'

import { WEEKDAYS } from './content'
import { telHref } from './shell'

/*
 * schema.org JSON-LD for search engines and AI assistants, built from what the loaders already
 * read from D1. Everything passes through `prune`, so a field that is empty, or still holds
 * "[Heiti verkefnis]"-style placeholder text, never reaches the page. The builders are pure:
 * they take plain values and return plain objects.
 */

/** A value that survived `prune`. */
type Json = string | number | boolean | null | Json[] | { [key: string]: Json }
/** A value on its way to `prune`: anything may be missing. */
type Draft = string | number | boolean | null | undefined | Draft[] | { [key: string]: Draft }
type Node = Record<string, Draft>

/** Text written as `[…]` from end to end is a placeholder. A prefix such as "[en] " is not. */
const PLACEHOLDER = /^\[[^\]]*\]$/

/** Text on one line, or undefined when it is empty or a placeholder. */
export function clean(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const text = value.replace(/\s+/g, ' ').trim()
  return text && !PLACEHOLDER.test(text) ? text : undefined
}

/**
 * The value without empty strings, placeholders, empty lists and objects that hold nothing but
 * their `@type`. An object with an `@id` or any other value is kept.
 */
export function prune(value: Draft): Json | undefined {
  if (typeof value === 'string') return clean(value)
  if (Array.isArray(value)) {
    const items = value.map(prune).filter((v) => v !== undefined)
    return items.length > 0 ? items : undefined
  }
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value).flatMap(([key, v]) => {
      const kept = prune(v)
      return kept === undefined ? [] : [[key, kept] as const]
    })
    return entries.every(([key]) => key === '@type') ? undefined : Object.fromEntries(entries)
  }
  return value ?? undefined
}

/** Script tags for `meta`: one per node that has anything left after `prune`. */
export function ldJson(...nodes: Node[]): MetaDescriptor[] {
  return nodes.flatMap((node) => {
    const kept = prune(node)
    if (typeof kept !== 'object' || kept === null || Array.isArray(kept)) return []
    return [{ 'script:ld+json': { '@context': 'https://schema.org', ...kept } }]
  })
}

/** The company in one language is the node of that language's home page; other pages point at it. */
export const businessId = (origin: string, homePath: string) => `${origin}${homePath}#business`

const DAY_URLS: Record<(typeof WEEKDAYS)[number], string> = {
  mon: 'https://schema.org/Monday',
  tue: 'https://schema.org/Tuesday',
  wed: 'https://schema.org/Wednesday',
  thu: 'https://schema.org/Thursday',
  fri: 'https://schema.org/Friday',
  sat: 'https://schema.org/Saturday',
  sun: 'https://schema.org/Sunday',
}

/**
 * "8:00" and "8.00" as "08:00"; anything that is not a time of day is undefined. "24:00" is
 * kept: it is how a business that closes at midnight writes it.
 */
export function clockTime(value: string | undefined): string | undefined {
  const match = /^(\d{1,2})[:.](\d{2})$/.exec(value?.trim() ?? '')
  if (!match) return undefined
  const [hours, minutes] = [Number(match[1]), Number(match[2])]
  if (hours > 24 || minutes > 59 || (hours === 24 && minutes > 0)) return undefined
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

/** A row of Opnunartími as it is stored in Stillingar. */
export interface OpeningRow {
  days?: readonly string[] | undefined
  opens?: string | undefined
  closes?: string | undefined
}

/** Rows with at least one known day and two valid times, days in week order. */
export function openingRows(rows: readonly OpeningRow[] = []) {
  return rows.flatMap((row) => {
    const days = WEEKDAYS.filter((d) => row.days?.includes(d))
    const opens = clockTime(row.opens)
    const closes = clockTime(row.closes)
    return days.length > 0 && opens && closes ? [{ days, opens, closes }] : []
  })
}

/** "691 8944" as "+3546918944". */
export const e164 = (phone: string | undefined) =>
  clean(phone) && telHref(phone ?? '').replace(/^tel:/, '')

export interface BusinessInput {
  origin: string
  locale: string
  /** The home page's path in this locale. */
  homePath: string
  /** Where the quote form is, when the home page has one. */
  quoteUrl?: string | undefined
  name?: string | undefined
  description?: string | undefined
  phone?: string | undefined
  email?: string | undefined
  area?: string | undefined
  hours?: readonly OpeningRow[] | undefined
  /** Social media pages. */
  links?: readonly (string | undefined)[] | undefined
  languages: readonly string[]
}

/** The company: a home and construction business, the closest schema.org type for landscaping. */
export function businessNode(b: BusinessInput): Node {
  const telephone = e164(b.phone)
  const email = clean(b.email)
  return {
    '@type': 'HomeAndConstructionBusiness',
    '@id': businessId(b.origin, b.homePath),
    name: b.name,
    url: b.origin + b.homePath,
    description: b.description,
    telephone,
    email,
    areaServed: b.area,
    openingHoursSpecification: openingRows(b.hours).map((row) => ({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: row.days.map((d) => DAY_URLS[d]),
      opens: row.opens,
      closes: row.closes,
    })),
    sameAs: (b.links ?? []).filter((l) => /^https?:\/\//.test(l ?? '')),
    // Without a way to reach them, a contact point says nothing.
    contactPoint:
      telephone || email
        ? {
            '@type': 'ContactPoint',
            contactType: 'customer service',
            telephone,
            email,
            url: b.quoteUrl,
            availableLanguage: [...b.languages],
          }
        : undefined,
  }
}

/** The company as a reference from another page's node. */
const providerOf = (origin: string, homePath: string, name: string | undefined) => ({
  '@type': 'Organization',
  '@id': businessId(origin, homePath),
  name,
})

export interface ServiceInput {
  slug: string
  name?: string | undefined
  description?: string | undefined
  items?: readonly (string | undefined)[] | undefined
}

/** The services on Þjónusta, each at its anchor on the page. */
export function serviceNodes(i: {
  origin: string
  /** Þjónusta's path in this locale. */
  path: string
  /** The home page's path in this locale, where the company's node is. */
  homePath: string
  providerName?: string | undefined
  area?: string | undefined
  services: readonly ServiceInput[]
}): Node {
  return {
    '@graph': i.services
      .filter((s) => clean(s.name))
      .map((s) => {
        const url = `${i.origin}${i.path}#${s.slug}`
        const items = (s.items ?? []).flatMap((item) => clean(item) ?? [])
        return {
          '@type': 'Service',
          '@id': url,
          url,
          name: s.name,
          serviceType: s.name,
          description: s.description,
          areaServed: i.area,
          provider: providerOf(i.origin, i.homePath, i.providerName),
          hasOfferCatalog:
            items.length > 0
              ? {
                  '@type': 'OfferCatalog',
                  name: s.name,
                  itemListElement: items.map((item) => ({
                    '@type': 'Offer',
                    itemOffered: { '@type': 'Service', name: item },
                  })),
                }
              : undefined,
        }
      }),
  }
}

/** One finished project. */
export function projectNode(i: {
  origin: string
  locale: string
  path: string
  /** The home page's path in this locale, where the company's node is. */
  homePath: string
  name?: string | undefined
  description?: string | undefined
  /** An absolute URL. */
  image?: string | undefined
  year?: number | undefined
  services?: readonly string[] | undefined
  providerName?: string | undefined
}): Node {
  return {
    '@type': 'CreativeWork',
    '@id': i.origin + i.path,
    url: i.origin + i.path,
    name: i.name,
    description: i.description,
    image: i.image,
    dateCreated: i.year === undefined ? undefined : String(i.year),
    inLanguage: i.locale,
    keywords: (i.services ?? []).map((s) => clean(s)).filter((s) => s !== undefined),
    creator: providerOf(i.origin, i.homePath, i.providerName),
  }
}

/** The projects on a list page, in the order shown. */
export function projectListNode(i: {
  origin: string
  projects: readonly { path: string; name?: string | undefined }[]
}): Node {
  return {
    '@type': 'ItemList',
    itemListElement: i.projects
      .filter((p) => clean(p.name))
      .map((p, n) => ({
        '@type': 'ListItem',
        position: n + 1,
        url: i.origin + p.path,
        name: p.name,
      })),
  }
}

/** The trail from the home page down to this page; a step with no name is left out. */
export function breadcrumbNode(
  origin: string,
  trail: readonly { name?: string | undefined; path: string }[],
): Node {
  const named = trail.filter((s) => clean(s.name))
  return {
    '@type': 'BreadcrumbList',
    itemListElement: named.map((s, n) => ({
      '@type': 'ListItem',
      position: n + 1,
      name: s.name,
      item: origin + s.path,
    })),
  }
}
