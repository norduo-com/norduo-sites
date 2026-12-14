import { getSingleton } from '@norduo/cms/server'
import { renderToStaticMarkup } from 'react-dom/server'

import { LockedPage } from '../app/components/LockedPage'
import { localeOf } from '../app/locale'
import cms from '../cms.config'

/** The closed page's HTML for this request, with the contact details from Stillingar. */
export async function lockedPage(request: Request, env: Env): Promise<string> {
  const locale = localeOf(request)
  // The page still closes the site if Stillingar can't be read; it only lacks the contacts.
  const settings = await getSingleton(env.DB, cms, 'settings', {
    locale,
    fields: ['company', 'phone', 'email'],
  }).catch(() => null)
  const page = (
    <LockedPage
      locale={locale}
      company={settings?.company ?? cms.site.name}
      phone={settings?.phone}
      email={settings?.email}
    />
  )
  return `<!DOCTYPE html>${renderToStaticMarkup(page)}`
}
