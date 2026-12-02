import Lenis from 'lenis'
import { animate, inView } from 'motion'
import { useEffect } from 'react'
import { useLocation } from 'react-router'

const EASE = [0.16, 1, 0.3, 1] as const
const FROM = {
  up: { y: 72 },
  left: { x: -110 },
  right: { x: 110 },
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
    const stops: (() => void)[] = []
    for (const el of document.querySelectorAll<HTMLElement>('[data-reveal]')) {
      // Already on screen, or above it after a jump to an anchor: leave it as it is.
      if (el.getBoundingClientRect().top < window.innerHeight) continue
      const from = FROM[(el.dataset.reveal ?? 'up') as keyof typeof FROM]
      const delay = Number(el.dataset.revealDelay ?? 0) / 1000
      // Cards keep a CSS transition on transform for hover. It would chase every frame of the
      // reveal and settle late, a second small move at the end, so it is off until the reveal ends.
      el.style.transition = 'none'
      void animate(el, { opacity: 0, ...from }, { duration: 0 })
      // Inside a sideways row (`data-reveal-root`), a card off to the right never comes into
      // view by scrolling down: watch the row instead, so every card shows with it.
      const stop = inView(
        el.closest<HTMLElement>('[data-reveal-root]') ?? el,
        () => {
          stop()
          void animate(el, { opacity: 1, x: 0, y: 0 }, { duration: 1.1, delay, ease: EASE }).then(
            () => el.style.removeProperty('transition'),
          )
        },
        { margin: '0px 0px -10% 0px' },
      )
      stops.push(stop)
    }
    return () => {
      for (const stop of stops) stop()
    }
  }, [pathname])

  return null
}
