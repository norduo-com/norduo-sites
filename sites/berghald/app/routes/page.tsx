import { pageAtPath, seoMeta } from '@norduo/cms'
import { getPage } from '@norduo/cms/server'
import { useTranslation } from 'react-i18next'

import { Blocks, renderBlocks } from '~/components/Blocks'
import { PageHeader } from '~/components/PageHeader'
import { cloudflare } from '~/context'
import { headTags } from '~/seo'

import cms from '../../cms.config'
import type { Route } from './+types/page'

type PageName = keyof typeof cms.pages

/** Pages a search engine has no use for: the thank-you page is only reached after the form. */
const NOINDEX: readonly PageName[] = ['thankYou']

export function meta({ loaderData }: Route.MetaArgs) {
  return loaderData.head
}

/**
 * Any page from cms.config.ts that has no screen of its own: Takk fyrir, Persónuvernd and
 * Vafrakökur. Its header and SEO from Vefstjórn, then its blocks, in the locale of the path.
 */
export async function loader({ context, request }: Route.LoaderArgs) {
  const { env } = context.get(cloudflare)
  const url = new URL(request.url)
  // routes.ts registers this file only at page paths, so the path always names a page.
  const at = pageAtPath(cms, url.pathname)
  if (!at) throw new Error(`No page at ${url.pathname}`)
  const name = at.page as PageName
  const page = await getPage(env.DB, cms, name, { locale: at.locale })
  const head = [
    ...headTags(seoMeta(cms.pages[name].seo, page ?? {}, { siteName: cms.site.name }), url),
    ...(NOINDEX.includes(name) ? [{ name: 'robots', content: 'noindex' }] : []),
  ]
  // Only the header goes to the browser, not the whole page.
  const header = page && {
    title: page.title,
    eyebrow: page.eyebrow,
    heading: page.heading,
    lead: page.lead,
  }
  const lastChanged =
    page && 'lastChanged' in page && typeof page.lastChanged === 'string'
      ? page.lastChanged
      : undefined
  const blocks = renderBlocks(page?.blocks, cms.blocks.text.fields.body.marks)
  return { name, head, header, blocks, lastChanged }
}

export default function Page({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation('site')
  const { name, header, blocks, lastChanged } = loaderData
  // Month names come from the site's own texts: the Worker's Intl has no Icelandic.
  const date = lastChanged?.split('-').map(Number)
  const [year, month, day] = date ?? []
  const written =
    year && month && day
      ? t('legal.date', { day, month: t(`projects.months.${String(month)}`), year })
      : undefined
  return (
    <>
      <PageHeader
        eyebrow={header?.eyebrow}
        heading={header?.heading ?? header?.title ?? t(`pages.${name}`)}
        lead={header?.lead}
      />
      <main id="main" className="flex flex-col gap-s2 px-g pt-s2">
        {written && <p className="text-muted">{t('legal.lastChanged', { date: written })}</p>}
        <Blocks blocks={blocks} />
      </main>
    </>
  )
}
