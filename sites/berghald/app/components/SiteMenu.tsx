import {
  type CSSProperties,
  type MouseEvent,
  type SyntheticEvent,
  useEffect,
  useId,
  useRef,
  useSyncExternalStore,
} from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'

import { QUOTE_ANCHOR, telHref, useShell } from '~/shell'

import { HomeLogo } from './HomeLogo'
import { Icon } from './Icon'
import { LanguageSwitch } from './LanguageSwitch'

/** From this width the header shows the page links itself (SiteNav). */
const WIDE = '(min-width: 1101px)'

const subscribe = () => () => undefined

/** Opened before hydration, so as a popover; never in a browser without popovers. */
function openAsPopover(dialog: HTMLDialogElement) {
  return Boolean(dialog.popover) && dialog.matches(':popover-open')
}

/** Closes the menu at once, whichever way it was opened. */
function hide(dialog: HTMLDialogElement) {
  delete dialog.dataset.closing
  if (dialog.open) dialog.close()
  else if (openAsPopover(dialog)) dialog.hidePopover()
}

/** What a link points at, when that is on the page already open. */
function placeOnThisPage(link: HTMLAnchorElement) {
  const { pathname, search } = window.location
  if (!link.hash || link.pathname !== pathname || link.search !== search) return null
  return document.getElementById(link.hash.slice(1))
}

/**
 * Focuses without scrolling, and with a ring only for someone using the keyboard: Safari
 * would otherwise ring a button focused from code after a tap.
 */
function focus(button: HTMLElement | null, byKeyboard: boolean) {
  const options: FocusOptions & { focusVisible: boolean } = {
    preventScroll: true,
    focusVisible: byKeyboard,
  }
  button?.focus(options)
}

/** The circle that opens and closes the menu is centred on this button. */
function circleFrom(button: HTMLElement | null, panel: HTMLElement | null) {
  if (!button || !panel) return
  const b = button.getBoundingClientRect()
  const p = panel.getBoundingClientRect()
  panel.style.setProperty('--cx', `${b.left + b.width / 2 - p.left}px`)
  panel.style.setProperty('--cy', `${b.top + b.height / 2 - p.top}px`)
}

/**
 * The full-screen menu on phones and tablets, and the button that opens it. It is a dialog
 * in the top layer, so the header box it sits in can't clip it. Without JavaScript the
 * buttons open and close it as a popover; with it, it is a modal dialog that keeps focus
 * inside and animates both ways. app.css holds the look, the motion and the scroll lock.
 */
export function SiteMenu() {
  const { t } = useTranslation('site')
  const shell = useShell()
  const { pathname } = useLocation()
  const id = useId()
  const opener = useRef<HTMLButtonElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const closer = useRef<HTMLButtonElement>(null)
  /** Whether the latest opening or closing came from the keyboard. */
  const byKeyboard = useRef(false)
  /** Where on this page the link that closed the menu leads, if it does. */
  const goingTo = useRef<HTMLElement>(null)
  const hydrated = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  )

  // Turning a tablet on its side can bring the header's own links back.
  useEffect(() => {
    const wide = matchMedia(WIDE)
    const onChange = () => {
      if (wide.matches && dialog.current) hide(dialog.current)
    }
    wide.addEventListener('change', onChange)
    return () => {
      wide.removeEventListener('change', onChange)
    }
  }, [])

  function open(event: MouseEvent) {
    // Already open as a popover: let the button close it.
    if (!dialog.current || openAsPopover(dialog.current)) return
    event.preventDefault()
    dialog.current.showModal()
    circleFrom(opener.current, panel.current)
    // A click from the keyboard has no click count.
    byKeyboard.current = event.detail === 0
    focus(closer.current, byKeyboard.current)
  }

  /** Plays the closing animation (none with reduced motion), then closes. */
  async function close() {
    const d = dialog.current
    if (!d || d.dataset.closing !== undefined) return
    circleFrom(closer.current, panel.current)
    d.dataset.closing = ''
    await Promise.allSettled(d.getAnimations({ subtree: true }).map((a) => a.finished))
    // The browser may have closed it in the meantime (a second Escape).
    if (d.hasAttribute('data-closing')) hide(d)
  }

  function onCancel(event: SyntheticEvent) {
    event.preventDefault()
    byKeyboard.current = true
    void close()
  }

  function onClose() {
    delete dialog.current?.dataset.closing
    const place = goingTo.current
    goingTo.current = null
    if (place) {
      // Focus goes along, so Tab carries on from there.
      if (!place.hasAttribute('tabindex')) place.tabIndex = -1
      focus(place, false)
      return
    }
    // Safari doesn't focus a button on click, so the dialog can't give focus back itself.
    focus(opener.current, byKeyboard.current)
  }

  const links = [{ name: 'home', href: shell.home, label: t('pages.home') }, ...shell.menu]
  const phone = shell.settings?.phone

  return (
    // Only the button hides on wide screens: an open menu must stay visible until it is
    // closed, since it locks the page behind it.
    <>
      <button
        ref={opener}
        type="button"
        popoverTarget={id}
        onClick={open}
        aria-haspopup="dialog"
        aria-label={t('nav.openMenu')}
        className="size-11 border-white/55 flex items-center justify-center rounded-full border min-[1101px]:hidden"
      >
        <Icon name="menu" />
      </button>
      {/* Lenis leaves wheel and touch alone in here. The click handler only watches the links
          inside, and Enter on a link is a click too. */}
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions */}
      <dialog
        ref={dialog}
        id={id}
        popover="auto"
        aria-label={t('nav.openMenu')}
        className="site-menu"
        data-lenis-prevent
        onCancel={onCancel}
        onClose={onClose}
        // Any link closes it; a link to a place on this page doesn't load a new one.
        onClick={(event) => {
          const link = (event.target as Element).closest('a')
          if (!link) return
          // Only the modal dialog reports its closing; a popover would leave this behind.
          goingTo.current = dialog.current?.open ? placeOnThisPage(link) : null
          byKeyboard.current = event.detail === 0
          void close()
        }}
      >
        <div ref={panel} className="site-menu-panel">
          <div className="site-menu-head gap-6 pt-6 flex items-center justify-between px-in">
            <HomeLogo />
            <div className="gap-3 flex items-center">
              <LanguageSwitch />
              <button
                ref={closer}
                type="button"
                popoverTarget={id}
                popoverTargetAction="hide"
                onClick={(event) => {
                  event.preventDefault()
                  byKeyboard.current = event.detail === 0
                  void close()
                }}
                aria-label={t('nav.closeMenu')}
                className="size-11 border-white/55 flex items-center justify-center rounded-full border"
              >
                <Icon name="close" />
              </button>
            </div>
          </div>
          <ul className="site-menu-links" style={{ '--n': links.length } as CSSProperties}>
            {links.map((l, i) => (
              <li key={l.name} style={{ '--i': i } as CSSProperties}>
                <a
                  href={l.href}
                  aria-current={
                    (l.name === 'home' ? pathname === l.href : shell.current(l.href))
                      ? 'page'
                      : undefined
                  }
                >
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
          <div className="site-menu-foot">
            {/* Without JavaScript a jump within the page would leave the menu over it; the
                empty query makes the browser load the page instead. */}
            <a
              href={hydrated ? shell.quote : `${shell.home}?#${QUOTE_ANCHOR}`}
              className="btn btn-acc"
            >
              {t('nav.quote')} <Icon name="arrow" />
            </a>
            {phone && (
              <a href={telHref(phone)} className="btn btn-line">
                <Icon name="phone" />
                {phone}
              </a>
            )}
            {shell.social.length > 0 && (
              <div className="site-menu-social">
                {shell.social.map((n) => (
                  <a
                    key={n.key}
                    href={n.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={n.icon ? n.label : undefined}
                    className={n.icon ? 'round' : 'btn btn-line btn-sm'}
                  >
                    {n.icon ? <Icon name={n.icon} /> : n.label}
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>
      </dialog>
    </>
  )
}
