import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Icon, type IconName } from './Icon'

export interface MenuItem {
  href: string
  label: string
  icon: IconName
  current: boolean
}

/**
 * The menu beside the screen. On a narrow window it is a drawer behind a button in the top
 * bar; while it is open the rest of the page is inert, and Escape or a click outside closes it.
 */
export function Shell({
  home,
  siteName,
  logo,
  title,
  items,
  children,
}: {
  /** Where the logo leads. */
  home: string
  siteName: string
  /** A logo that reads on the dark sidebar; the site's name is shown without one. */
  logo?: string
  title: string
  items: MenuItem[]
  children: ReactNode
}) {
  const { t } = useTranslation('vefstjorn')
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  const closer = useRef<HTMLButtonElement>(null)
  const drawer = useId()
  const brand = logo ? <img src={logo} alt={siteName} /> : <span>{siteName}</span>

  useEffect(() => {
    if (!open) return
    const returnTo = opener.current
    closer.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    // The stylesheet's breakpoint: past it there is no drawer to be open.
    const wide = window.matchMedia('(min-width: 901px)')
    const onResize = () => {
      if (wide.matches) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    wide.addEventListener('change', onResize)
    return () => {
      document.removeEventListener('keydown', onKey)
      wide.removeEventListener('change', onResize)
      returnTo?.focus()
    }
  }, [open])

  return (
    <div className="vs">
      <header className="vs-topbar" inert={open}>
        <a href={home}>{brand}</a>
        <button
          ref={opener}
          type="button"
          className="vs-menu-btn"
          aria-label={t('nav.open')}
          aria-expanded={open}
          aria-controls={drawer}
          onClick={() => {
            setOpen(true)
          }}
        >
          <Icon name="menu" size={24} />
        </button>
      </header>
      <div id={drawer} className="vs-side" data-open={open || undefined}>
        <div className="vs-side-head">
          <a href={home} className="vs-brand">
            {brand}
            <span className="vs-kicker">{title}</span>
          </a>
          <button
            ref={closer}
            type="button"
            className="vs-menu-btn"
            aria-label={t('nav.close')}
            onClick={() => {
              setOpen(false)
            }}
          >
            <Icon name="close" />
          </button>
        </div>
        <nav aria-label={t('nav.label')} className="vs-nav">
          {items.map((item) => (
            <a key={item.href} href={item.href} aria-current={item.current ? 'page' : undefined}>
              <Icon name={item.icon} />
              {item.label}
            </a>
          ))}
        </nav>
      </div>
      {open && (
        // Pointer only; keyboards have Escape and the close button.
        <div
          className="vs-scrim"
          aria-hidden="true"
          onClick={() => {
            setOpen(false)
          }}
        />
      )}
      <main className="vs-main" inert={open}>
        {children}
      </main>
    </div>
  )
}
