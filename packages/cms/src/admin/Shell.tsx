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
  const close = () => {
    setOpen(false)
  }
  const brand = logo ? <img src={logo} alt={siteName} /> : <span>{siteName}</span>

  useEffect(() => {
    if (!open) return
    const returnTo = opener.current
    closer.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    // The stylesheet's breakpoint: past it there is no drawer to be open.
    const narrow = window.matchMedia('(max-width: 900px)')
    const onResize = () => {
      if (!narrow.matches) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    narrow.addEventListener('change', onResize)
    return () => {
      document.removeEventListener('keydown', onKey)
      narrow.removeEventListener('change', onResize)
      returnTo?.focus()
    }
  }, [open])

  return (
    <div className="vs">
      <header className="vs-topbar" inert={open}>
        <div className="vs-topbar-box">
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
        </div>
      </header>
      <div id={drawer} className="vs-side" data-open={open || undefined}>
        <div className="vs-side-head">
          {/* Links close it too, so Back doesn't restore the page with the drawer open. */}
          <a href={home} className="vs-brand" onClick={close}>
            {brand}
            <span className="vs-kicker">{title}</span>
          </a>
          <button
            ref={closer}
            type="button"
            className="vs-menu-btn"
            aria-label={t('nav.close')}
            onClick={close}
          >
            <Icon name="close" />
          </button>
        </div>
        <nav aria-label={t('nav.label')} className="vs-nav">
          {items.map((item) => (
            <a
              key={item.href}
              href={item.href}
              aria-current={item.current ? 'page' : undefined}
              onClick={close}
            >
              <Icon name={item.icon} />
              {item.label}
            </a>
          ))}
        </nav>
      </div>
      {open && (
        // Pointer only; keyboards have Escape and the close button.
        <div className="vs-scrim" aria-hidden="true" onClick={close} />
      )}
      <main className="vs-main" inert={open}>
        {children}
      </main>
    </div>
  )
}
