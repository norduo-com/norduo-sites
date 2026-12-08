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
        const { mount, framingFor } = await import('./hero-scene')
        if (cancelled) return
        const scene = mount(cv, {
          ...framingFor(window.innerWidth, window.innerHeight),
          framing: framingFor,
          phone,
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
        document.addEventListener('visibilitychange', sync)
        stops.push(
          () => {
            io.disconnect()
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
      data-ready={ready ? '' : undefined}
      className="hero-poster inset-0 absolute"
      aria-hidden="true"
    >
      {/* The hero poster: the scene's first frame, drawn once per framing by
          scripts/render-hero-posters.mjs and placed by app.css so it lines up with the live
          camera at any box size. It is the LCP, so it is not lazy. It stays opaque until the
          canvas has faded in over it, then goes. */}
      <picture>
        <source
          media="(max-height: 520px) and (orientation: landscape)"
          srcSet="/hero/poster-ls.webp"
          type="image/webp"
        />
        <source
          media="(max-width: 760px) and (orientation: portrait)"
          srcSet="/hero/poster-sm.webp"
          type="image/webp"
        />
        <source media="(max-width: 1100px)" srcSet="/hero/poster-md.webp" type="image/webp" />
        <img
          src="/hero/poster-lg.webp"
          alt=""
          width={2064}
          height={860}
          fetchPriority="high"
          decoding="async"
          className="hero-poster-img"
        />
      </picture>
      <canvas
        ref={canvas}
        data-hero-canvas={ready ? 'ready' : 'loading'}
        className={`relative size-full transition-opacity duration-300 ${ready ? 'opacity-100' : 'opacity-0'}`}
      />
    </div>
  )
}
