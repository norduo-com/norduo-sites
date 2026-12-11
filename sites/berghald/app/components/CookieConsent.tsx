import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { OPEN_EVENT, readConsent, startAnalytics, stopAnalytics, writeConsent } from '~/consent'
import { useShell } from '~/shell'

/** Appears this long after load, and only when no choice is stored (DESIGN.md, cookie bar). */
const SHOW_AFTER_MS = 1200

/** Length of the exit animation (`.cookie-bar` in app.css). */
const EXIT_MS = 300

/**
 * The cookie bar. It renders nothing on the server and on the first client render, so the
 * SSR output is the plain page; after hydration it reads `berghald_samthykki`, starts Google
 * Analytics if statistics were accepted, and shows itself if no choice is stored. The footer
 * link and the button on the cookies page reopen it with the settings showing.
 */
export function CookieConsent() {
  const { t } = useTranslation('site')
  const { legal, analyticsId } = useShell()
  const cookiesHref = legal.find((l) => l.name === 'cookies')?.href
  const [open, setOpen] = useState(false)
  // Playing the exit animation; the bar stays mounted until it ends.
  const [closing, setClosing] = useState(false)
  const [settings, setSettings] = useState(false)
  const [statistics, setStatistics] = useState(false)
  // Opened by the visitor (not by the timer): focus moves in, Esc closes, focus goes back.
  const [asked, setAsked] = useState(false)
  const dialog = useRef<HTMLDivElement>(null)
  const opener = useRef<Element | null>(null)
  const titleId = useId()
  const textId = useId()
  const statisticsId = useId()

  useEffect(() => {
    const saved = readConsent()
    if (saved?.statistics) startAnalytics(analyticsId)
    const timer = saved
      ? undefined
      : setTimeout(() => {
          setOpen(true)
        }, SHOW_AFTER_MS)
    const reopen = () => {
      clearTimeout(timer)
      opener.current = document.activeElement
      setStatistics(readConsent()?.statistics ?? false)
      setSettings(true)
      setAsked(true)
      setClosing(false)
      setOpen(true)
    }
    window.addEventListener(OPEN_EVENT, reopen)
    return () => {
      clearTimeout(timer)
      window.removeEventListener(OPEN_EVENT, reopen)
    }
  }, [analyticsId])

  // The mobile call bar slides away while this one is open (CallButton).
  useEffect(() => {
    if (!open || closing) return
    document.documentElement.dataset.cookieBar = ''
    return () => {
      delete document.documentElement.dataset.cookieBar
    }
  }, [open, closing])

  // Unmounts after the exit animation; `reopen` during it cancels this.
  const finish = useCallback(() => {
    setOpen(false)
    setClosing(false)
    setSettings(false)
    setAsked(false)
  }, [])

  const close = useCallback(() => {
    if (opener.current instanceof HTMLElement) opener.current.focus()
    // No animation to wait for under prefers-reduced-motion.
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) finish()
    else setClosing(true)
  }, [finish])

  // Fallback if `animationend` never fires (e.g. a hidden tab).
  useEffect(() => {
    if (!closing) return
    const timer = setTimeout(finish, EXIT_MS + 150)
    return () => {
      clearTimeout(timer)
    }
  }, [closing, finish])

  // Opened by the visitor: focus moves in, and Esc closes without changing the choice.
  useEffect(() => {
    if (!open || !asked || closing) return
    dialog.current?.focus()
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, asked, closing, close])

  const choose = (statisticsAccepted: boolean) => {
    writeConsent({ statistics: statisticsAccepted })
    if (statisticsAccepted) startAnalytics(analyticsId)
    else stopAnalytics(analyticsId)
    close()
  }

  if (!open) return null
  return (
    <div
      ref={dialog}
      role="dialog"
      aria-labelledby={titleId}
      aria-describedby={textId}
      tabIndex={-1}
      data-state={closing ? 'closed' : 'open'}
      // It unmounts when its exit animation ends (the timer above is the fallback).
      onAnimationEnd={(e) => {
        if (closing && e.target === e.currentTarget) finish()
      }}
      className="cookie-bar bg-card sm:right-auto sm:w-full sm:max-w-[480px] gap-4 fixed right-g bottom-g left-g z-[60] flex flex-col rounded-card p-tp shadow-[0_20px_60px_rgb(20_24_26/0.25)] focus:outline-none"
    >
      <h2 id={titleId} className="leading-tight text-[22px]">
        {t('consent.title')}
      </h2>
      <p id={textId} className="text-muted text-[15px]">
        {t('consent.text')}{' '}
        {cookiesHref && (
          <a href={cookiesHref} className="text-ink underline">
            {t('consent.more')}
          </a>
        )}
      </p>
      {settings ? (
        // One switch, so saving is the only action: off and "Vista" withdraws consent.
        <div className="gap-3 flex flex-col">
          <Category title={t('consent.necessary')}>
            <span className="bg-sage px-3 py-1 text-sm text-green rounded-full whitespace-nowrap">
              {t('consent.alwaysOn')}
            </span>
          </Category>
          <Category
            id={statisticsId}
            title={t('consent.statistics')}
            text={t('consent.statisticsText')}
          >
            <Switch on={statistics} labelledBy={statisticsId} onChange={setStatistics} />
          </Category>
          <button
            type="button"
            className="btn btn-dark h-12"
            onClick={() => {
              choose(statistics)
            }}
          >
            {t('consent.save')}
          </button>
        </div>
      ) : (
        <>
          {/* Rejecting is as prominent as accepting: same size and style. */}
          <div className="gap-2.5 flex">
            <button
              type="button"
              className="btn btn-dark h-12 flex-1"
              onClick={() => {
                choose(false)
              }}
            >
              {t('consent.reject')}
            </button>
            <button
              type="button"
              className="btn btn-dark h-12 flex-1"
              onClick={() => {
                choose(true)
              }}
            >
              {t('consent.accept')}
            </button>
          </div>
          <button
            type="button"
            className="self-start text-[15px] underline"
            aria-expanded={false}
            onClick={() => {
              setStatistics(readConsent()?.statistics ?? false)
              setSettings(true)
            }}
          >
            {t('consent.settings')}
          </button>
        </>
      )}
    </div>
  )
}

/** One cookie category: its title (and description) on the left, its status or switch on the right. */
function Category({
  id,
  title,
  text,
  children,
}: {
  id?: string
  title: string
  text?: string
  children: ReactNode
}) {
  return (
    <div className="gap-4 border-line pt-3 flex items-center justify-between border-t">
      <div>
        <p id={id} className="font-normal text-[15px]">
          {title}
        </p>
        {text && <p className="text-sm text-muted">{text}</p>}
      </div>
      {children}
    </div>
  )
}

/** The on/off switch: the knob sits fully inside the track, left when off and right when on. */
function Switch({
  on,
  labelledBy,
  onChange,
}: {
  on: boolean
  labelledBy: string
  onChange: (on: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-labelledby={labelledBy}
      onClick={() => {
        onChange(!on)
      }}
      className={`h-6.5 w-11 relative shrink-0 rounded-full transition-colors duration-200 ${on ? 'bg-green' : 'bg-[#c9cec8]'}`}
    >
      <span
        className={`top-0.75 left-0.75 size-5 bg-white absolute rounded-full transition-transform duration-200 ${on ? 'translate-x-4.5' : 'translate-x-0'}`}
      />
    </button>
  )
}
