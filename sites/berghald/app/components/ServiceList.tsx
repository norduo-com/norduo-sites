import type { MediaInfo } from '@norduo/cms'
import { useTranslation } from 'react-i18next'

import { QUOTE_ANCHOR, useShell } from '~/shell'

import { Icon } from './Icon'
import { Photo } from './Photo'

/** A published service as the Þjónusta loader sends it to the browser. */
export interface ServiceView {
  slug: string
  name: string
  description?: string | undefined
  items: string[]
  photo: MediaInfo | null
  dark: boolean
  /** The season label's key under `seasons`, when the service is in demand now but not all year. */
  season: string | null
  /** The address of its projects (Verkefni filtered to it), when it has "Sjá verkefni" and any. */
  projectsHref: string | null
}

/**
 * The Þjónustulisti block: a jump menu, then one card per service, the image on alternating
 * sides. The loader has already put the services in season first.
 */
export function ServiceList({ services }: { services: readonly ServiceView[] }) {
  const { t } = useTranslation('site')
  const { home } = useShell()
  if (services.length === 0) return null
  return (
    <section data-block="serviceList" aria-label={t('services.jump')}>
      <nav aria-label={t('services.jump')} className="mb-7 gap-2 flex flex-wrap">
        {services.map((s) => (
          <a
            key={s.slug}
            href={`#${s.slug}`}
            className="fade-fill h-10 border-neutral-400 bg-white px-4 text-sm hover:border-ink hover:bg-ink hover:text-white inline-flex items-center rounded-full border"
          >
            {s.name}
          </a>
        ))}
      </nav>
      <div className="flex flex-col gap-grid">
        {services.map((s, i) => (
          <article
            key={s.slug}
            id={s.slug}
            className={`md:grid-cols-2 scroll-mt-24 grid items-center gap-in rounded-card p-cp ${
              s.dark ? 'bg-ink text-white' : 'bg-card'
            }`}
          >
            {s.photo && (
              <Photo
                media={s.photo}
                sizes="(min-width: 1100px) 45vw, 100vw"
                className={`aspect-4/3 w-full rounded-img object-cover ${i % 2 ? 'md:order-2' : ''}`}
              />
            )}
            <div
              className={`gap-4 px-2 pt-1 pb-3 md:py-tp flex flex-col ${i % 2 ? 'md:pl-tp md:pr-0' : 'md:pr-tp md:pl-0'}`}
            >
              {s.season && (
                <span className="px-2.5 py-1 text-xs font-medium self-start rounded-full bg-[#e6eff9] text-[#1f477f]">
                  {t(`seasons.${s.season}`)}
                </span>
              )}
              <h2 className="text-[clamp(30px,3vw,40px)]">{s.name}</h2>
              {s.description && (
                <p className={s.dark ? 'text-white/75' : 'text-muted'}>{s.description}</p>
              )}
              {s.items.length > 0 && (
                <ul className="my-1 gap-x-5 gap-y-2.5 sm:grid-cols-2 font-normal grid text-[15px]">
                  {s.items.map((item) => (
                    <li key={item} className="gap-2.5 flex items-start">
                      <span className={`mt-0.5 shrink-0 ${s.dark ? 'text-acc' : 'text-green'}`}>
                        <Icon name="check" />
                      </span>
                      {item}
                    </li>
                  ))}
                </ul>
              )}
              <div className="gap-2.5 flex flex-wrap">
                {s.projectsHref && (
                  <a href={s.projectsHref} className="btn btn-sm border border-current">
                    {t('services.projects')}
                    <Icon name="arrow" size={16} />
                  </a>
                )}
                <a
                  href={`${home}?job=${s.slug}#${QUOTE_ANCHOR}`}
                  className={`btn btn-sm ${s.dark ? 'btn-acc' : 'bg-ink text-white'}`}
                >
                  {t('services.quote')}
                  <Icon name="arrow" size={16} />
                </a>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
