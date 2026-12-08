import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useMatches } from 'react-router'

import { openCookieSettings } from '~/consent'
import { telHref, useShell } from '~/shell'

import { Icon } from './Icon'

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

/**
 * The CTA box (if its heading is filled in) and the dark footer: the footer text, the menu,
 * contact details and social links from Stillingar, a faded logo and the legal line.
 */
export function Footer() {
  const { t } = useTranslation('site')
  const shell = useShell()
  const { footer, settings } = shell
  // A page can leave the quote box out: its loader returns `hideCta: true`.
  const hideCta = useMatches().some(
    (m) => (m.loaderData as { hideCta?: boolean } | undefined)?.hideCta === true,
  )
  const cta = hideCta ? undefined : footer?.cta
  const links: Record<string, string | undefined> = settings?.social ?? {}
  const social = Object.entries(SOCIAL).flatMap(([key, net]) => {
    const href = links[key]
    return href ? [{ key, href, ...net }] : []
  })
  return (
    <>
      {cta?.heading && (
        <section className="wrap mt-s">
          <div
            data-reveal="up"
            className="bg-deep gap-6 text-white flex flex-wrap items-end justify-between rounded-box p-in"
          >
            <div className="gap-3.5 max-w-2xl flex flex-col">
              {cta.eyebrow && <p className="eyebrow text-acc">{cta.eyebrow}</p>}
              <h2 className="h2">{cta.heading}</h2>
              {cta.lead && <p className="lead text-white/80">{cta.lead}</p>}
            </div>
            <div className="gap-2.5 flex flex-wrap">
              <a href={shell.quote} className="btn btn-acc">
                {cta.button ?? t('nav.quote')} <Icon name="arrow" />
              </a>
              {settings?.phone && (
                <a href={telHref(settings.phone)} className="btn btn-line">
                  <Icon name="phone" />
                  {settings.phone}
                </a>
              )}
            </div>
          </div>
        </section>
      )}
      <div className="wrap mt-s2">
        <footer className="bg-ink text-white pb-7 overflow-hidden rounded-box px-in pt-in">
          <div className="gap-x-12 gap-y-8 lg:flex-row lg:items-start flex flex-col items-stretch">
            {footer?.text && (
              <p className="leading-tight lg:flex-[1_1_280px] lg:text-left text-center text-[clamp(26px,2.6vw,36px)] whitespace-pre-line">
                {footer.text}
              </p>
            )}
            <div className="gap-x-4 gap-y-8 lg:gap-12 lg:justify-start flex flex-wrap justify-between">
              <FooterColumn heading={t('footer.pages')}>
                {shell.menu.map((l) => (
                  <li key={l.name}>
                    <a href={l.href} className="hover:text-acc">
                      {l.label}
                    </a>
                  </li>
                ))}
                <li>
                  <a href={shell.quote} className="hover:text-acc">
                    {t('nav.quote')}
                  </a>
                </li>
              </FooterColumn>
              {[settings?.phone, settings?.email].some(Boolean) && settings && (
                <FooterColumn
                  heading={t('footer.contact')}
                  className="max-lg:order-last max-lg:basis-full"
                  listClassName="max-lg:flex-row max-lg:flex-wrap max-lg:justify-between max-lg:gap-x-6"
                >
                  {settings.phone && (
                    <li>
                      <a
                        href={telHref(settings.phone)}
                        className="gap-2.5 hover:text-acc flex items-center"
                      >
                        <Icon name="phone" size={16} />
                        {settings.phone}
                      </a>
                    </li>
                  )}
                  {settings.email && (
                    <li>
                      <a
                        href={`mailto:${settings.email}`}
                        className="gap-2.5 hover:text-acc flex items-center"
                      >
                        <Icon name="mail" size={16} />
                        {settings.email}
                      </a>
                    </li>
                  )}
                </FooterColumn>
              )}
              {social.length > 0 && (
                <FooterColumn heading={t('footer.follow')}>
                  {social.map((n) => (
                    <li key={n.key}>
                      <a
                        href={n.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="gap-2.5 hover:text-acc flex items-center"
                      >
                        {n.icon && <Icon name={n.icon} size={16} />}
                        {n.label}
                      </a>
                    </li>
                  ))}
                </FooterColumn>
              )}
            </div>
          </div>
          <div aria-hidden="true" className="my-s2 overflow-hidden opacity-[0.16]">
            <img
              src="/logo_w.png"
              alt=""
              width="1200"
              height="179"
              className="mx-auto h-auto w-4/5"
            />
          </div>
          <div className="gap-x-6 gap-y-3 border-white/15 pt-5 text-sm text-white/60 max-md:flex-col max-md:items-center max-md:text-center flex flex-wrap justify-between border-t">
            {settings?.company && (
              <span>
                © {new Date().getFullYear()} {settings.company}
                {settings.kennitala && ` · ${t('footer.kennitala')} ${settings.kennitala}`}
              </span>
            )}
            <nav
              aria-label={t('footer.legal')}
              className="gap-x-6 gap-y-2 max-md:justify-center flex flex-wrap"
            >
              {shell.legal.map((l) => (
                <a key={l.name} href={l.href} className="hover:text-white">
                  {l.label}
                </a>
              ))}
              <button type="button" onClick={openCookieSettings} className="hover:text-white">
                {t('footer.cookieSettings')}
              </button>
              <a href="/vefstjorn" className="hover:text-white">
                {t('footer.admin')}
              </a>
            </nav>
          </div>
        </footer>
      </div>
      <a
        href="https://norduo.com"
        target="_blank"
        rel="noopener noreferrer"
        className="gap-2 text-muted pt-5 pb-24 text-sm md:pb-8 flex items-baseline justify-center"
      >
        {t('footer.madeBy')}
        <img src="/norduo.svg" alt="Norduo" width="382" height="122" className="h-5 w-auto" />
      </a>
    </>
  )
}

function FooterColumn({
  heading,
  className,
  listClassName,
  children,
}: {
  heading: string
  className?: string
  listClassName?: string
  children: ReactNode
}) {
  return (
    <div className={className}>
      <h2 className="footer-heading">{heading}</h2>
      <ul className={`gap-2.5 flex flex-col ${listClassName ?? ''}`}>{children}</ul>
    </div>
  )
}
