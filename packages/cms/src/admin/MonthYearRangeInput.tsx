import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Icon } from './Icon'

const FIRST_YEAR = 1900
const LAST_YEAR = 2100
const two = (n: number) => String(n).padStart(2, '0')

/** `2025-05` as year 2025 and month 5, or nothing for a value that isn't one. */
function parse(value: string | undefined) {
  const match = /^(\d{4})-(\d{2})$/.exec(value ?? '')
  return match ? { year: Number(match[1]), month: Number(match[2]) } : undefined
}

/**
 * One month and one year, picked from a panel under a button: a year with arrows, and the
 * twelve months in Icelandic. Month names come from our own texts, so they read the same in
 * every browser (a native month input follows the browser's language). The panel floats over
 * the page, so the card behind it keeps its height; opening it scrolls it fully into view,
 * and it is as wide as its picker, so it fits a phone.
 *
 * Keys in the months: the arrows move by a month or a row, Home and End to the ends of the
 * year, Page up and Page down a year, Enter or Space picks, Esc closes.
 */
function MonthYearInput({
  label,
  value,
  fallbackYear,
  invalid,
  describedBy,
  onChange,
}: {
  label: string
  /** `yyyy-mm`, or nothing. */
  value: string | undefined
  /** The year the panel opens on while nothing is picked. */
  fallbackYear: number
  invalid: boolean
  describedBy: string | undefined
  onChange: (value: string | undefined) => void
}) {
  const { t } = useTranslation('vefstjorn')
  const id = useId()
  const picked = parse(value)
  const [open, setOpen] = useState(false)
  const [cursor, setCursor] = useState({ year: fallbackYear, month: 1 })
  /** Move focus into the months after the next render (opening, or an arrow past the year). */
  const focusMonth = useRef(false)
  const root = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const months = useRef<(HTMLButtonElement | null)[]>([])

  // Close on a press outside (also a tap on a phone) or when Tab leaves, so a panel never stays
  // open behind the next one. Pressing the toggle is left to the toggle.
  useEffect(() => {
    if (!open) return
    const away = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', away)
    return () => {
      document.removeEventListener('pointerdown', away)
    }
  }, [open])

  useEffect(() => {
    if (!open || !focusMonth.current) return
    focusMonth.current = false
    // Bring the whole panel on screen (a floating one can reach past the edge), then focus
    // inside it without a second scroll.
    panel.current?.scrollIntoView({ block: 'nearest' })
    months.current[cursor.month - 1]?.focus({ preventScroll: true })
  }, [open, cursor])

  const toggle = () => {
    if (open) {
      setOpen(false)
      return
    }
    setCursor(picked ?? { year: fallbackYear, month: new Date().getMonth() + 1 })
    focusMonth.current = true
    setOpen(true)
  }
  const close = () => {
    setOpen(false)
    trigger.current?.focus()
  }
  const move = (by: number) => {
    // Counting months from year 0 lets an arrow step over new year.
    const index = cursor.year * 12 + (cursor.month - 1) + by
    const year = Math.floor(index / 12)
    if (year < FIRST_YEAR || year > LAST_YEAR) return
    focusMonth.current = true
    setCursor({ year, month: (index % 12) + 1 })
  }
  const onKeyDown = (e: KeyboardEvent) => {
    const keys: Record<string, () => void> = {
      ArrowLeft: () => {
        move(-1)
      },
      ArrowRight: () => {
        move(1)
      },
      ArrowUp: () => {
        move(-3)
      },
      ArrowDown: () => {
        move(3)
      },
      PageUp: () => {
        move(-12)
      },
      PageDown: () => {
        move(12)
      },
      Home: () => {
        move(1 - cursor.month)
      },
      End: () => {
        move(12 - cursor.month)
      },
      Escape: close,
    }
    // The year's arrows keep their own keys; only the months and Esc are handled here.
    const onMonth = (e.target as HTMLElement).classList.contains('vs-monthpick-month')
    const act = e.key === 'Escape' || onMonth ? keys[e.key] : undefined
    if (!act) return
    e.preventDefault()
    act()
  }
  const pick = (month: number) => {
    onChange(`${String(cursor.year)}-${two(month)}`)
    close()
  }
  const step = (by: number) => {
    setCursor({ ...cursor, year: Math.min(LAST_YEAR, Math.max(FIRST_YEAR, cursor.year + by)) })
  }

  const valueId = `${id}-value`
  return (
    <div
      ref={root}
      className="vs-monthpick"
      onBlur={(e) => {
        const next = e.relatedTarget
        if (open && next instanceof Node && !e.currentTarget.contains(next)) setOpen(false)
      }}
    >
      <span id={`${id}-label`} className="vs-label">
        {label}
      </span>
      <button
        ref={trigger}
        type="button"
        className="vs-input vs-monthpick-btn"
        aria-labelledby={`${id}-label ${valueId}`}
        aria-describedby={describedBy}
        data-invalid={invalid ? '' : undefined}
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        onClick={toggle}
      >
        <span id={valueId} className={picked ? undefined : 'text-vs-muted'}>
          {picked
            ? `${t(`months.${String(picked.month)}`)} ${String(picked.year)}`
            : t('monthYearRange.choose')}
        </span>
      </button>
      {open && (
        <div
          ref={panel}
          id={`${id}-panel`}
          role="group"
          aria-label={t('monthYearRange.months', { year: cursor.year })}
          className="vs-monthpick-panel"
        >
          <div className="vs-monthpick-year">
            <button
              type="button"
              className="vs-btn vs-btn-sec vs-monthpick-step"
              aria-label={t('monthYearRange.previousYear')}
              disabled={cursor.year <= FIRST_YEAR}
              onKeyDown={onKeyDown}
              onClick={() => {
                step(-1)
              }}
            >
              <Icon name="left" size={18} />
            </button>
            <span aria-live="polite" className="vs-monthpick-title">
              <span className="sr-only">{t('monthYearRange.year')} </span>
              {cursor.year}
            </span>
            <button
              type="button"
              className="vs-btn vs-btn-sec vs-monthpick-step"
              aria-label={t('monthYearRange.nextYear')}
              disabled={cursor.year >= LAST_YEAR}
              onKeyDown={onKeyDown}
              onClick={() => {
                step(1)
              }}
            >
              <Icon name="right" size={18} />
            </button>
          </div>
          <div className="vs-monthpick-grid">
            {Array.from({ length: 12 }, (_, i) => {
              const month = i + 1
              const current = picked?.year === cursor.year && picked.month === month
              return (
                <button
                  key={month}
                  ref={(el) => {
                    months.current[i] = el
                  }}
                  type="button"
                  className="vs-monthpick-month"
                  aria-pressed={current}
                  tabIndex={month === cursor.month ? 0 : -1}
                  onKeyDown={onKeyDown}
                  onFocus={() => {
                    if (month !== cursor.month) setCursor({ ...cursor, month })
                  }}
                  onClick={() => {
                    pick(month)
                  }}
                >
                  {t(`months.${String(month)}`)}
                </button>
              )
            })}
          </div>
          {picked && (
            <button
              type="button"
              className="vs-link vs-monthpick-clear"
              onClick={() => {
                onChange(undefined)
                close()
              }}
            >
              {t('monthYearRange.clear')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * A monthYearRange() field: a start and an end, each its own month and year picker. Nothing
 * picked leaves the value out; one end alone is kept, and validation asks for the other.
 */
export function MonthYearRangeInput({
  value,
  invalid,
  describedBy,
  onChange,
}: {
  value: unknown
  invalid: boolean
  describedBy: string | undefined
  onChange: (value: unknown) => void
}) {
  const { t } = useTranslation('vefstjorn')
  const range = (typeof value === 'object' && value !== null ? value : {}) as {
    from?: string
    to?: string
  }
  const set = (end: 'from' | 'to', next: string | undefined) => {
    const out = { ...range, [end]: next }
    onChange(out.from === undefined && out.to === undefined ? undefined : out)
  }
  const thisYear = new Date().getFullYear()
  return (
    <div className="vs-monthpick-range">
      <MonthYearInput
        label={t('monthYearRange.from')}
        value={range.from}
        fallbackYear={thisYear}
        invalid={invalid}
        describedBy={describedBy}
        onChange={(v) => {
          set('from', v)
        }}
      />
      <MonthYearInput
        label={t('monthYearRange.to')}
        value={range.to}
        fallbackYear={parse(range.from)?.year ?? thisYear}
        invalid={invalid}
        describedBy={describedBy}
        onChange={(v) => {
          set('to', v)
        }}
      />
    </div>
  )
}
