import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { OPEN_EVENT, readConsent, startAnalytics, stopAnalytics, writeConsent } from '~/consent'
import { useShell } from '~/shell'

/** Appears this long after load, and only when no choice is stored (DESIGN.md, cookie bar). */
const SHOW_AFTER_MS = 1200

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
  const [settings, setSettings] = useState(false)
  const [statistics, setStatistics] = useState(false)
  // Opened by the visitor (not by the timer): focus moves in, Esc closes, focus goes back.
  const [asked, setAsked] = useState(false)
  const dialog = useRef<HTMLDivElement>(null)
  const opener = useRef<Element | null>(null)
  const titleId = useId()
  const textId = useId()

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
    if (!open) return
    document.documentElement.dataset.cookieBar = ''
    return () => {
      delete document.documentElement.dataset.cookieBar
    }
  }, [open])

  const close = useCallback(() => {
    setOpen(false)
    setSettings(false)
    setAsked(false)
    if (opener.current instanceof HTMLElement) opener.current.focus()
  }, [])

  // Opened by the visitor: focus moves in, and Esc closes without changing the choice.
  useEffect(() => {
    if (!open || !asked) return
    dialog.current?.focus()
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, asked, close])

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
      className="bg-card sm:right-auto sm:w-full sm:max-w-[480px] gap-4 fixed right-g bottom-g left-g z-[60] flex flex-col rounded-card p-tp shadow-[0_20px_60px_rgb(20_24_26/0.25)] focus:outline-none"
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
      {settings && (
        <div className="gap-3 flex flex-col">
          <Toggle label={t('consent.necessary')} text={t('consent.necessaryText')} on locked />
          <Toggle
            label={t('consent.statistics')}
            text={t('consent.statisticsText')}
            on={statistics}
            onChange={setStatistics}
          />
          <button
            type="button"
            className="btn btn-sm btn-dark"
            onClick={() => {
              choose(statistics)
            }}
          >
            {t('consent.save')}
          </button>
        </div>
      )}
      <div className="gap-2.5 flex">
        <button
          type="button"
          className="btn btn-line h-12 flex-1"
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
      {!settings && (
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
      )}
    </div>
  )
}

/** A switch with a label and a line of explanation; the necessary one is on and locked. */
function Toggle({
  label,
  text,
  on,
  locked,
  onChange,
}: {
  label: string
  text: string
  on: boolean
  locked?: boolean
  onChange?: (on: boolean) => void
}) {
  const id = useId()
  return (
    <div className="gap-4 flex items-center justify-between">
      <div>
        <p id={id} className="font-normal text-[15px]">
          {label}
        </p>
        <p className="text-sm text-muted">{text}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-labelledby={id}
        disabled={locked}
        onClick={() => {
          onChange?.(!on)
        }}
        className={`h-7.5 w-13 relative shrink-0 rounded-full transition-colors disabled:opacity-60 ${on ? 'bg-green' : 'bg-[#c9cec8]'}`}
      >
        <span
          className={`inset-y-0 size-6 bg-white absolute my-auto rounded-full transition-transform ${on ? 'translate-x-5.5' : 'translate-x-0.75'}`}
        />
      </button>
    </div>
  )
}
