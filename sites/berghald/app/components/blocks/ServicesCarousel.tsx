import type { MediaInfo } from '@norduo/cms'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import type { Season } from '~/seasons'

import { Icon } from '../Icon'
import { Photo } from '../Photo'
import { useScrollEnds } from '../useScrollEnds'

export interface ServiceCard {
  slug: string
  name: string
  text?: string | undefined
  image: MediaInfo | null
  alt?: string | undefined
  href: string
  /** Set when the service is busy now but not all year round: shown as a tag. */
  season?: Season | undefined
}

export interface ServicesCarouselBlock {
  type: 'servicesCarousel'
  eyebrow?: string | undefined
  heading?: string | undefined
  buttonText?: string | undefined
  /** Where "Sjá alla þjónustu" goes. */
  href: string
  services: ServiceCard[]
}

/** The services marked "Sýna á forsíðu", in season order, in a row that scrolls sideways. */
export function ServicesCarousel({ block }: { block: ServicesCarouselBlock }) {
  const { t } = useTranslation('site')
  const track = useRef<HTMLDivElement>(null)
  const prev = useRef<HTMLButtonElement>(null)
  const next = useRef<HTMLButtonElement>(null)
  const { atStart, atEnd } = useScrollEnds(track)
  const label = block.buttonText ?? t('home.allServices')
  const scroll = (direction: -1 | 1) => {
    const el = track.current
    const card = el?.querySelector<HTMLElement>('.scard')
    if (!el || !card) return
    const step = card.offsetWidth + 16
    // One card on a phone; on a wide screen as many as fit.
    const fits = window.innerWidth <= 760 ? 1 : Math.max(1, Math.floor(el.clientWidth / step))
    el.scrollBy({ left: direction * fits * step, behavior: 'smooth' })
  }
  // A button that disables itself under the keyboard hands focus to the other one.
  useEffect(() => {
    if (atEnd && document.activeElement === next.current && !atStart) prev.current?.focus()
    if (atStart && document.activeElement === prev.current && !atEnd) next.current?.focus()
  }, [atStart, atEnd])
  return (
    <section data-block="servicesCarousel" aria-labelledby="services-heading">
      {/* `relative` here and on the link below: the track's shadow room reaches under both,
          and Safari would otherwise give it their taps. */}
      <div className="sechead relative">
        <div>
          {block.eyebrow && <p className="eyebrow text-green">{block.eyebrow}</p>}
          <h2 id="services-heading" className="h2">
            {block.heading}
          </h2>
        </div>
        <div className="gap-2.5 flex items-center">
          <a href={block.href} className="btn btn-dark btn-sm max-md:hidden">
            {label} <Icon name="arrow" size={16} />
          </a>
          <button
            type="button"
            ref={prev}
            className="icon-btn max-md:hidden"
            disabled={atStart}
            aria-label={t('home.prevService')}
            onClick={() => {
              scroll(-1)
            }}
          >
            <Icon name="back" />
          </button>
          <button
            type="button"
            ref={next}
            className="icon-btn max-md:hidden"
            disabled={atEnd}
            aria-label={t('home.nextService')}
            onClick={() => {
              scroll(1)
            }}
          >
            <Icon name="arrow" />
          </button>
        </div>
      </div>
      <div ref={track} className="car" data-reveal-root>
        {block.services.map((service, i) => (
          <a
            key={service.slug}
            href={service.href}
            className="scard"
            data-reveal="up"
            data-reveal-delay={Math.min(i, 3) * 100}
          >
            {service.image && (
              <div className="im">
                <Photo
                  media={service.image}
                  alt={service.alt ?? service.image.alt ?? ''}
                  sizes="(min-width: 768px) 340px, 80vw"
                />
              </div>
            )}
            {service.season && <span className="season">{t(`seasons.${service.season}`)}</span>}
            <h3>{service.name}</h3>
            {service.text && <p>{service.text}</p>}
            <span className="link">
              {t('home.readMore')} <Icon name="arrow" size={16} />
            </span>
          </a>
        ))}
      </div>
      <a href={block.href} className="btn btn-dark mt-7 md:hidden relative w-full">
        {label} <Icon name="arrow" size={16} />
      </a>
    </section>
  )
}
