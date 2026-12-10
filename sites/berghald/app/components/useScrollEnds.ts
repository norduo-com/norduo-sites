import type { RefObject } from 'react'
import { useEffect, useState } from 'react'

export interface ScrollEnds {
  /** Nothing more to scroll back to (also true when everything fits). */
  atStart: boolean
  /** Nothing more to scroll forward to (also true when everything fits). */
  atEnd: boolean
}

// Sub-pixel scroll positions and snap rounding leave up to a pixel of slack.
const SLACK = 2

/**
 * Where a sideways-scrolling row is: at its start, at its end, or both when it all fits.
 * The shared state behind every carousel's previous/next buttons. It updates on scroll, when
 * the row or one of its items changes size, and on window resize. The first render assumes
 * the row overflows, so the server HTML and the first client render agree.
 */
export function useScrollEnds(track: RefObject<HTMLElement | null>): ScrollEnds {
  const [ends, setEnds] = useState<ScrollEnds>({ atStart: true, atEnd: false })

  useEffect(() => {
    const el = track.current
    if (!el) return
    const update = () => {
      const atStart = el.scrollLeft <= SLACK
      const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - SLACK
      setEnds((prev) =>
        prev.atStart === atStart && prev.atEnd === atEnd ? prev : { atStart, atEnd },
      )
    }
    update()
    el.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    // The row's own size changes with the window; its items change when content loads or
    // is edited, which moves scrollWidth without resizing the row.
    const observer = new ResizeObserver(update)
    observer.observe(el)
    for (const child of el.children) observer.observe(child)
    return () => {
      el.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
      observer.disconnect()
    }
  }, [track])

  return ends
}
