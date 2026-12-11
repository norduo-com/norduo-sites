import { pageAtPath, pagePath } from '@norduo/cms'
import { getPage } from '@norduo/cms/server'
import { useTranslation } from 'react-i18next'

import { loadBlocks } from '~/blocks.server'
import { Blocks, isProse } from '~/components/Blocks'
import { Icon } from '~/components/Icon'
import { PageHeader } from '~/components/PageHeader'
import { openCookieSettings } from '~/consent'
import { cloudflare } from '~/context'
import { useLocale } from '~/locale'
import { breadcrumbs, pageLabel, pageMeta } from '~/page-meta'
import { headTags } from '~/seo'
import { telHref } from '~/shell'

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
  // A client-side navigation asks for `<path>.data`; the page is the path without it.
  url.pathname = url.pathname.replace(/\.data$/, '')
  // routes.ts registers this file only at page paths, so the path always names a page.
  const at = pageAtPath(cms, url.pathname)
  if (!at) throw new Error(`No page at ${url.pathname}`)
  const name = at.page as PageName
  const page = await getPage(env.DB, cms, name, { locale: at.locale })
  const head = [
    ...headTags(pageMeta(name, page, at.locale), url),
    ...breadcrumbs(url.origin, at.locale, [
      { name: pageLabel(name, page, at.locale), path: pagePath(cms, name, at.locale) ?? '/' },
    ]),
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
  const blocks = await loadBlocks(env.DB, page?.blocks, { locale: at.locale })
  // These pages end at the footer, with no quote box before it (the footer reads `hideCta`).
  return { name, head, header, blocks, lastChanged, hideCta: true }
}

/** The lead with a phone number in it as a link, as on the prototype's thank-you page. */
function LeadWithPhone({ text }: { text: string }) {
  return text.split(/(\d{3} \d{4})/).map((part, i) =>
    i % 2 === 1 ? (
      <a key={i} href={telHref(part)}>
        {part}
      </a>
    ) : (
      part
    ),
  )
}

/** Takk fyrir: a full-height centred hero with a check, the lead, the steps and two buttons. */
function ThankYou({
  header,
  blocks,
}: Pick<Route.ComponentProps['loaderData'], 'header' | 'blocks'>) {
  const { t } = useTranslation('site')
  const locale = useLocale()
  const steps = blocks.filter((b) => b.type === 'nextSteps')
  const rest = blocks.filter((b) => b.type !== 'nextSteps')
  return (
    <>
      <PageHeader fill>
        <div className="done">
          <div className="done-txt">
            <span className="tick" aria-hidden="true">
              <svg
                width="64"
                height="64"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M5 12.5l4.5 4.5L19 7" />
              </svg>
            </span>
            <h1 className="max-w-3xl text-[clamp(40px,5.4vw,80px)] leading-[1.05] wrap-anywhere hyphens-auto">
              {header?.heading ?? header?.title ?? t('pages.thankYou')}
            </h1>
            {header?.lead && (
              <p className="lead max-w-xl text-white/85">
                <LeadWithPhone text={header.lead} />
              </p>
            )}
            <Blocks blocks={steps} />
            <div className="done-btns">
              <a href={pagePath(cms, 'projects', locale) ?? '/'} className="btn btn-acc">
                {t('thanks.projects')} <Icon name="arrow" />
              </a>
              <a href={pagePath(cms, 'home', locale) ?? '/'} className="btn btn-line">
                {t('thanks.home')}
              </a>
            </div>
          </div>
        </div>
      </PageHeader>
      {/* Always there, so the skip link has a target; padded only when it has content. */}
      <main id="main" className={rest.length > 0 ? 'wrap flex flex-col gap-s2 pt-s2' : undefined}>
        <Blocks blocks={rest} />
      </main>
    </>
  )
}

export default function Page({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation('site')
  const { name, header, blocks, lastChanged } = loaderData
  if (name === 'thankYou') return <ThankYou header={header} blocks={blocks} />
  // Month names come from the site's own texts: the Worker's Intl has no Icelandic.
  const [year, month, day] = lastChanged?.split('-').map(Number) ?? []
  const written =
    year && month && day
      ? t('legal.date', { day, month: t(`projects.months.${String(month)}`), year })
      : undefined
  const contents = blocks.flatMap((b) =>
    (b.type === 'text' || b.type === 'cookieTable') && b.id && b.heading
      ? [{ id: b.id, heading: b.heading }]
      : [],
  )
  // The text column is 760px wide; any other block follows it at full width.
  const text = blocks.filter(isProse)
  const wide = blocks.filter((b) => !isProse(b))
  return (
    <>
      <PageHeader
        eyebrow={header?.eyebrow}
        heading={header?.heading ?? header?.title ?? t(`pages.${name}`)}
        lead={header?.lead}
      />
      <main id="main" className="wrap pt-s2">
        <div className="legalgrid">
          {contents.length > 0 && (
            <nav className="toc" aria-label={t('legal.toc')}>
              {contents.map((c) => (
                <a key={c.id} href={`#${c.id}`}>
                  {c.heading}
                </a>
              ))}
            </nav>
          )}
          <div className="prose">
            {written && <p className="text-muted">{t('legal.lastChanged', { date: written })}</p>}
            <Blocks blocks={text} inProse />
            {name === 'cookies' && (
              <div>
                <button type="button" className="btn btn-dark" onClick={openCookieSettings}>
                  {t('cookies.settings')}
                </button>
              </div>
            )}
          </div>
        </div>
        {wide.length > 0 && (
          <div className="mt-s2 flex flex-col gap-s2">
            <Blocks blocks={wide} />
          </div>
        )}
      </main>
    </>
  )
}
