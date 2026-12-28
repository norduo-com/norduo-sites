import { type CSSProperties, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Icon, type IconName } from './Icon'

export interface MenuItem {
  href: string
  label: string
  icon: IconName
  current: boolean
  /** Why the screen needs the user, after its name: marks the item and the menu button. */
  alert?: string
}

/**
 * The menu beside the screen. On a narrow window it is a full-screen menu behind a button in
 * the top bar; while it is open the rest of the page is inert, and Escape closes it.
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
  const menu = useId()
  const close = () => {
    setOpen(false)
  }
  const brand = logo ? <img src={logo} alt={siteName} /> : <span>{siteName}</span>
  const alerted = items.find((item) => item.alert)
  const openLabel = alerted
    ? `${t('nav.open')}, ${alerted.label.toLocaleLowerCase('is')} ${alerted.alert ?? ''}`
    : t('nav.open')

  useEffect(() => {
    if (!open) return
    const returnTo = opener.current
    closer.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    // The stylesheet's breakpoint: past it there is no menu to be open.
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
            aria-label={openLabel}
            aria-expanded={open}
            aria-controls={menu}
            onClick={() => {
              setOpen(true)
            }}
          >
            <Icon name="menu" size={24} />
            {alerted && <span aria-hidden="true" className="vs-topdot" />}
          </button>
        </div>
      </header>
      <div id={menu} className="vs-side" data-open={open || undefined}>
        <div className="vs-side-head">
          {/* Links close it too, so Back doesn't restore the page with the menu open. */}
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
          {items.map((item, i) => (
            <a
              key={item.href}
              href={item.href}
              aria-current={item.current ? 'page' : undefined}
              aria-label={item.alert ? `${item.label}, ${item.alert}` : undefined}
              onClick={close}
              // Its turn in the menu's staggered entrance.
              style={{ '--i': i } as CSSProperties}
            >
              <Icon name={item.icon} />
              {item.label}
              {item.alert && (
                <span aria-hidden="true" className="vs-navdot">
                  !
                </span>
              )}
            </a>
          ))}
        </nav>
      </div>
      <main className="vs-main" inert={open}>
        {children}
      </main>
    </div>
  )
}
