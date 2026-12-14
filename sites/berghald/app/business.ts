import { getSingleton } from '@norduo/cms/server'

import cms from '../cms.config'
import { QUOTE_ANCHOR } from './shell'
import { businessNode, clean } from './structured-data'

/** What Stillingar says about the company that search engines and AI assistants read. */
export function readBusiness(db: D1Database, locale: string) {
  return getSingleton(db, cms, 'settings', {
    locale,
    fields: ['company', 'phone', 'email', 'social', 'serviceArea', 'openingHours'],
  })
}

export type BusinessSettings = NonNullable<Awaited<ReturnType<typeof readBusiness>>>

/** The company's schema.org node, from Stillingar and the home page's own text. */
export function businessFor(
  settings: BusinessSettings | null,
  at: {
    origin: string
    locale: string
    homePath: string
    description: string | null
    /** The home page has a quote form to link to. */
    hasQuoteForm: boolean
  },
) {
  return businessNode({
    origin: at.origin,
    locale: at.locale,
    homePath: at.homePath,
    quoteUrl: at.hasQuoteForm ? `${at.origin}${at.homePath}#${QUOTE_ANCHOR}` : undefined,
    name: clean(settings?.company) ?? cms.site.name,
    description: at.description ?? undefined,
    phone: settings?.phone,
    email: settings?.email,
    area: settings?.serviceArea,
    hours: settings?.openingHours,
    links: Object.values(settings?.social ?? {}),
    languages: cms.site.locales,
  })
}
