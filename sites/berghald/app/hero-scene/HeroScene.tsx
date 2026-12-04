import { useEffect, useRef, useState } from 'react'

import { posterOnly, readEnvironment } from './poster-only'

/**
 * The hero's picture spot. The server renders only the poster (the green panel behind it,
 * until the poster images arrive with the real scene), so the page is finished without
 * JavaScript. After hydration, when the browser is idle, the scene chunk is imported and its
 * canvas fades in over the poster after the first frame. The poster stays for reduced
 * motion, Save-Data/2g and no WebGL, and then three is never downloaded.
 *
 * The scene pauses while it is out of view or the tab is hidden, and is disposed on unmount
 * (a route change).
 */
export function HeroScene({ phone }: { phone?: string | undefined }) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const el = box.current
    const cv = canvas.current
    if (!el || !cv || posterOnly(readEnvironment())) return

    let cancelled = false
    let dispose: (() => void) | undefined
    const stops: (() => void)[] = []

    const start = async () => {
      try {
        const { mount } = await import('./hero-scene')
        if (cancelled) return
        const { width, height } = el.getBoundingClientRect()
        const scene = mount(cv, {
          phone,
          width,
          height,
          onFirstFrame: () => {
            setReady(true)
          },
        })
        dispose = scene.dispose

        let visible = true
        const sync = () => {
          scene.setActive(visible && !document.hidden)
        }

        const io = new IntersectionObserver(([entry]) => {
          visible = entry?.isIntersecting ?? true
          sync()
        })
        io.observe(el)
        const ro = new ResizeObserver(([entry]) => {
          if (entry) scene.resize(entry.contentRect.width, entry.contentRect.height)
        })
        ro.observe(el)
        document.addEventListener('visibilitychange', sync)
        stops.push(
          () => {
            io.disconnect()
          },
          () => {
            ro.disconnect()
          },
          () => {
            document.removeEventListener('visibilitychange', sync)
          },
        )
      } catch {
        // No WebGL after all, or the chunk failed to load: the poster stays.
      }
    }

    // At idle, so the chunk never competes with the poster (the LCP) or hydration.
    // Safari has no requestIdleCallback.
    const hasIdle = 'requestIdleCallback' in window
    const idle = hasIdle
      ? window.requestIdleCallback(() => void start(), { timeout: 3000 })
      : window.setTimeout(() => void start(), 1500)

    return () => {
      cancelled = true
      if (hasIdle) window.cancelIdleCallback(idle)
      else window.clearTimeout(idle)
      stops.forEach((stop) => {
        stop()
      })
      dispose?.()
    }
  }, [phone])

  return (
    <div
      ref={box}
      data-hero-poster
      className="inset-0 pointer-events-none absolute -z-10"
      aria-hidden="true"
    >
      <canvas
        ref={canvas}
        data-hero-canvas={ready ? 'ready' : 'loading'}
        className={`size-full transition-opacity duration-700 ${ready ? 'opacity-100' : 'opacity-0'}`}
      />
    </div>
  )
}
