import Lenis from 'lenis'
import { inView } from 'motion'
import { useEffect } from 'react'
import { useLocation } from 'react-router'

const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)'
const FROM = {
  up: 'translateY(72px)',
  left: 'translateX(-110px)',
  right: 'translateX(110px)',
} as const

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Smooth scrolling (Lenis) and the scroll reveal for the whole public site, started after
 * hydration. Anything marked `data-reveal="up|left|right"` (optionally `data-reveal-delay`
 * in ms) that is below the fold fades and slides in when it comes into view; what is already
 * on screen, or on a page without JavaScript, is left alone. Both stay off for people who
 * asked for less motion.
 */
export function PageMotion() {
  const { pathname } = useLocation()

  useEffect(() => {
    if (reducedMotion()) return
    const lenis = new Lenis({ lerp: 0.085, wheelMultiplier: 0.95, anchors: true })
    let frame = requestAnimationFrame(function raf(time) {
      lenis.raf(time)
      frame = requestAnimationFrame(raf)
    })
    return () => {
      cancelAnimationFrame(frame)
      lenis.destroy()
    }
  }, [])

  useEffect(() => {
    if (reducedMotion()) return
    // Elements hidden below and not yet revealed. On leaving the page they are shown again:
    // React can keep the same element on the next page (a filtered list keyed by slug), and
    // it must not stay invisible there.
    const waiting = new Map<HTMLElement, () => void>()
    for (const el of document.querySelectorAll<HTMLElement>('[data-reveal]')) {
      // Already on screen, or above it after a jump to an anchor: leave it as it is.
      if (el.getBoundingClientRect().top < window.innerHeight) continue
      const from = FROM[(el.dataset.reveal ?? 'up') as keyof typeof FROM]
      const delay = Number(el.dataset.revealDelay ?? 0)
      // Buttons and cards keep a CSS transition on transform for hover. While the reveal runs it
      // is off: it would replay the reveal's last step as a small second move. The reveal is a
      // plain Web Animation, which leaves no inline style behind to block the hover lift.
      el.style.transition = 'none'
      el.style.opacity = '0'
      el.style.transform = from
      // Inside a sideways row (`data-reveal-root`), a card off to the right never comes into
      // view by scrolling down: watch the row instead, so every card shows with it.
      const stop = inView(
        el.closest<HTMLElement>('[data-reveal-root]') ?? el,
        () => {
          stop()
          waiting.delete(el)
          el.style.removeProperty('opacity')
          el.style.removeProperty('transform')
          el.animate(
            [
              { opacity: 0, transform: from },
              { opacity: 1, transform: 'none' },
            ],
            { duration: 1100, delay, easing: EASE, fill: 'backwards' },
          )
            .finished.then(() => el.style.removeProperty('transition'))
            .catch(() => undefined)
        },
        { margin: '0px 0px -10% 0px' },
      )
      waiting.set(el, stop)
    }
    return () => {
      for (const [el, stop] of waiting) {
        stop()
        el.style.removeProperty('opacity')
        el.style.removeProperty('transform')
        el.style.removeProperty('transition')
      }
    }
  }, [pathname])

  return null
}
