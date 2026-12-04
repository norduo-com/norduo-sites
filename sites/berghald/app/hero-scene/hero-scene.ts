import {
  AmbientLight,
  BoxGeometry,
  Color,
  DirectionalLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from 'three'

/**
 * The hero scene. This is the only module that imports three, and it is only ever loaded with
 * a dynamic import (see HeroScene.tsx), so it becomes its own chunk, `hero-scene-<hash>.js`,
 * which scripts/check-hero-size.mjs holds to 150 KB gzip.
 *
 * PLACEHOLDER: a spinning block stands in until the prototype's scene is ported here. The
 * contract stays the same: `mount(canvas, opts)` draws until `dispose()` is called.
 */
export interface MountOptions {
  /** The phone number painted on the truck. */
  phone?: string | undefined
  /** Which framing to use; see `framingFor`. */
  width: number
  height: number
  /** Called after the first frame has been drawn, so the poster can fade out. */
  onFirstFrame?: (() => void) | undefined
}

export interface HeroScene {
  dispose: () => void
  /** Pauses or resumes drawing (out of view, hidden tab). */
  setActive: (active: boolean) => void
  resize: (width: number, height: number) => void
}

/** Framing presets by canvas width: ≤760, ≤1100, wider. */
export function framingFor(width: number) {
  if (width <= 760) return { zoom: 0.8, shift: 0 }
  if (width <= 1100) return { zoom: 0.9, shift: 0.5 }
  return { zoom: 1, shift: 1 }
}

/** Capped on small screens so phones draw fewer pixels. */
const MAX_DPR = 1.5

export function mount(canvas: HTMLCanvasElement, opts: MountOptions): HeroScene {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_DPR))
  renderer.setClearColor(new Color('#000000'), 0)

  const scene = new Scene()
  const camera = new PerspectiveCamera(35, 1, 0.1, 100)
  camera.position.set(0, 1.2, 6)

  scene.add(new AmbientLight('#ffffff', 1.2))
  const sun = new DirectionalLight('#ffffff', 2)
  sun.position.set(3, 5, 4)
  scene.add(sun)

  const geometry = new BoxGeometry(1.6, 1, 1)
  const material = new MeshStandardMaterial({ color: '#c8b07a' })
  const block = new Mesh(geometry, material)
  scene.add(block)

  function resize(width: number, height: number) {
    const { zoom, shift } = framingFor(width)
    renderer.setSize(width, height, false)
    camera.aspect = width / Math.max(height, 1)
    camera.zoom = zoom
    block.position.x = shift
    camera.updateProjectionMatrix()
  }
  resize(opts.width, opts.height)

  let frame = 0
  let running = true
  let first = true
  let last = 0

  function draw(now: number) {
    frame = requestAnimationFrame(draw)
    block.rotation.y += (now - (last || now)) / 1000
    last = now
    renderer.render(scene, camera)
    if (first) {
      first = false
      opts.onFirstFrame?.()
    }
  }
  frame = requestAnimationFrame(draw)

  return {
    resize,
    setActive(active) {
      if (active === running) return
      running = active
      last = 0
      if (active) frame = requestAnimationFrame(draw)
      else cancelAnimationFrame(frame)
    },
    dispose() {
      cancelAnimationFrame(frame)
      geometry.dispose()
      material.dispose()
      renderer.dispose()
    },
  }
}
