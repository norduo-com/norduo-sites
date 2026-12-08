import type { BufferGeometry, Material, MeshStandardMaterialParameters, Object3D } from 'three'
import {
  BoxGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  Mesh,
  MeshStandardMaterial,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  RepeatWrapping,
  Scene,
  Shape,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  WebGLRenderer,
} from 'three'

/**
 * The hero scene: a Berghald crane truck backs onto a turntable slab with a garden, the crane
 * lifts stones into a wall, plants pop up, the dog jumps in and out, then the truck drives
 * off and the slab turns to the next garden. Everything is procedural (no models or image
 * files) and loops every 2 × LOOP seconds.
 *
 * Ported from the prototype's `mount(canvas, opts) → dispose`. This is the only module that
 * imports three and it is only reached through a dynamic import (see HeroScene.tsx), so it
 * becomes its own chunk, `hero-scene-<hash>.js`, which scripts/check-hero-size.mjs holds to
 * 150 KB gzip. Keep the file name.
 */
/** What `framingFor` returns: how the scene sits in the canvas. */
export interface Framing {
  shift?: number | undefined
  zoom?: number | undefined
  alignRight?: number | undefined
  drop?: number | undefined
}

export interface MountOptions {
  /** Phone number painted on the truck, e.g. "691 8944". */
  phone?: string | undefined
  /** Shifts the scene sideways, as a share of the canvas width, on wide canvases. */
  shift?: number | undefined
  /**
   * Pushes the scene right until the right edge of the big platform meets the canvas edge. The
   * number is how far that edge sits from the scene's centre, in canvas heights. Beats `shift`.
   */
  alignRight?: number | undefined
  /** Moves the scene down, as a share of the canvas height. */
  drop?: number | undefined
  /** Camera distance factor: below 1 is closer. */
  zoom?: number | undefined
  /**
   * Chooses the framing from the viewport size. Called on every resize, so the scene follows
   * the CSS breakpoints (rotating a phone, resizing a window). Replaces `shift`, `zoom`,
   * `alignRight` and `drop` once it has run. `start` is only read at mount.
   */
  framing?: ((viewportWidth: number, viewportHeight: number) => Framing) | undefined
  /** Where in the animation (seconds) to start. */
  start?: number | undefined
  /** Called after the first frame has been drawn, so the poster can fade out. */
  onFirstFrame?: (() => void) | undefined
}

export interface HeroScene {
  /** Pauses or resumes drawing (out of view, hidden tab). */
  setActive: (active: boolean) => void
  dispose: () => void
}

/**
 * The framing presets of the prototype: a phone in portrait (≤760 wide), ≤1100 wide, and wider.
 * A phone on its side (short and wide) gets its own: the scene sits to the right, so the text
 * has the left. The conditions mirror the media queries in app.css and HeroScene.tsx (a 700 × 600
 * window is not a portrait phone: it gets the md layout, poster and framing).
 */
export function framingFor(width: number, height = Infinity): Framing & { start: number } {
  if (height <= 520 && width > height)
    return { alignRight: 0.68, zoom: 1.4, drop: 0.03, start: 1.5 }
  if (width <= 760 && height >= width) return { zoom: 0.95, start: 1.5 }
  if (width <= 1100) return { zoom: 1, start: 1.4 }
  return { shift: 0.14, zoom: 1, start: 1.75 }
}

/** Seconds of one half of the loop; the slab turns 180° and the second garden takes over. */
const LOOP = 31.5

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
/** Smoothstep. */
const smooth = (x: number) => {
  const t = clamp01(x)
  return t * t * (3 - 2 * t)
}
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
/** Ease out with a little overshoot. */
const backOut = (x: number) => {
  const t = clamp01(x)
  const s = 1.7
  return 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2)
}
/** Small seeded random numbers, so every visit builds the same garden. */
function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

export function mount(canvas: HTMLCanvasElement, opts: MountOptions = {}): HeroScene {
  // The framing follows the viewport (see `resize`), so a rotated phone or a resized window
  // switches presets just as the CSS switches layout.
  let shift = opts.shift ?? 0
  let zoom = opts.zoom ?? 1
  let alignRight = opts.alignRight
  let drop = opts.drop ?? 0
  const small = window.innerWidth <= 1100

  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
  // Lighter on small screens: fewer pixels and a smaller shadow map.
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFSoftShadowMap

  const scene = new Scene()
  const camera = new PerspectiveCamera(34, 1.6, 4, 90)
  scene.add(new HemisphereLight(0xffffff, 0x35553a, 1.25))
  const sun = new DirectionalLight(0xfff4e0, 2.4)
  sun.position.set(7, 13, 9)
  sun.castShadow = true
  const shadowSize = small ? 1024 : 2048
  sun.shadow.mapSize.set(shadowSize, shadowSize)
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 50 })
  sun.shadow.bias = -0.0005
  sun.shadow.normalBias = 0.03
  scene.add(sun)

  const mat = (color: number | Color, extra: MeshStandardMaterialParameters = {}) =>
    new MeshStandardMaterial({ color, roughness: 0.9, metalness: 0, ...extra })

  // Textures drawn on a 2D canvas. Drawn again once the web font is in, so the text is Outfit.
  const textures: CanvasTexture[] = []
  const repaints: (() => void)[] = []
  function paintedTexture(
    width: number,
    height: number,
    paint: (g: CanvasRenderingContext2D, w: number, h: number) => void,
  ) {
    const el = document.createElement('canvas')
    el.width = width
    el.height = height
    const g = el.getContext('2d')
    if (g) paint(g, width, height)
    const texture = new CanvasTexture(el)
    texture.colorSpace = SRGBColorSpace
    texture.anisotropy = 4
    textures.push(texture)
    repaints.push(() => {
      if (!g) return
      paint(g, width, height)
      texture.needsUpdate = true
    })
    return texture
  }

  const logoTexture = paintedTexture(512, 256, (g, w, h) => {
    g.fillStyle = '#f3f3ee'
    g.fillRect(0, 0, w, h)
    g.strokeStyle = '#14181a'
    g.lineWidth = 13
    g.lineJoin = 'miter'
    g.beginPath()
    g.moveTo(196, 150)
    g.lineTo(262, 50)
    g.lineTo(328, 150)
    g.closePath()
    g.stroke()
    g.beginPath()
    g.moveTo(150, 150)
    g.lineTo(206, 78)
    g.lineTo(232, 112)
    g.stroke()
    g.beginPath()
    g.moveTo(150, 150)
    g.lineTo(250, 150)
    g.stroke()
    g.fillStyle = '#14181a'
    g.font = '600 62px Outfit, Arial, sans-serif'
    g.textAlign = 'center'
    g.fillText('BERGHALD', w / 2, 228)
  })
  const phoneText = `S: ${opts.phone ?? '691 8944'}`
  const phoneTexture = paintedTexture(1024, 128, (g, w, h) => {
    g.fillStyle = '#f3f3ee'
    g.fillRect(0, 0, w, h)
    g.fillStyle = '#1f2c3d'
    g.font = '600 96px Outfit, Arial, sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(phoneText, w / 2, h / 2 + 4)
  })
  const pavingTexture = paintedTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#b4b8b4'
    g.fillRect(0, 0, w, h)
    const rand = rng(5)
    for (let row = 0; row < 4; row++) {
      for (let col = -1; col < 3; col++) {
        const v = 168 + Math.floor(rand() * 26)
        g.fillStyle = `rgb(${String(v)},${String(v + 3)},${String(v)})`
        g.fillRect(col * 128 + (row % 2 ? 64 : 0) + 3, row * 64 + 3, 122, 58)
      }
    }
  })
  pavingTexture.wrapS = pavingTexture.wrapT = RepeatWrapping
  void document.fonts.ready.then(() => {
    repaints.forEach((repaint) => {
      repaint()
    })
  })

  const m = {
    grass: mat(0x86bb6a),
    soil: mat(0x6a4b35),
    rock: mat(0x474d50, { flatShading: true }),
    hedge: mat(0x2f6a3b, { flatShading: true }),
    leaf: mat(0x2f7040, { flatShading: true }),
    leaf2: mat(0x3d8046, { flatShading: true }),
    trunk: mat(0x5b4331),
    road: mat(0x565c5f),
    white: mat(0xf3f3ee, { roughness: 0.55 }),
    dark: mat(0x23282b, { roughness: 0.7 }),
    grey: mat(0x8d9498, { roughness: 0.5, metalness: 0.3 }),
    glass: mat(0x24333a, { roughness: 0.25 }),
    blue: mat(0x2f5fae, { roughness: 0.55 }),
    blue2: mat(0x24477f, { roughness: 0.55 }),
    red: mat(0xa8362c, { roughness: 0.7 }),
    amber: mat(0xff9d2e, { emissive: 0xff7a00, emissiveIntensity: 0.6 }),
    lamp: mat(0xfff6d8, { emissive: 0xfff0b0, emissiveIntensity: 0.4 }),
    bush: mat(0x5ea552, { flatShading: true }),
    flower: mat(0xf2e9b0),
    wall: mat(0x8f9d83),
    roof: mat(0x4b5258),
    trim: mat(0xf5f5f0),
    step: mat(0x9aa0a0, { flatShading: true }),
    fur: mat(0xd98a3d),
    fur2: mat(0xf0c489),
    nose: mat(0x1c1c1c, { roughness: 0.4 }),
  }

  /** A mesh with shadows, placed and added to `parent`. */
  function put(
    geometry: BufferGeometry,
    material: Material,
    x = 0,
    y = 0,
    z = 0,
    parent?: Object3D,
  ) {
    const mesh = new Mesh(geometry, material)
    mesh.position.set(x, y, z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    if (parent) parent.add(mesh)
    return mesh
  }
  /** A box: width, height, depth, material, x, y, z, parent. */
  const box = (
    w: number,
    h: number,
    d: number,
    material: Material,
    x?: number,
    y?: number,
    z?: number,
    parent?: Object3D,
  ) => put(new BoxGeometry(w, h, d), material, x, y, z, parent)

  /** Nudges the vertices of a low-poly geometry so rocks and bushes look rough. */
  function jitter<T extends BufferGeometry>(geometry: T, amount: number, seed: number): T {
    const rand = rng(seed)
    const pos = geometry.attributes.position
    if (!pos) return geometry
    const seen = new Map<string, [number, number, number]>()
    for (let i = 0; i < pos.count; i++) {
      const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`
      if (!seen.has(key)) {
        seen.set(key, [(rand() - 0.5) * amount, (rand() - 0.5) * amount, (rand() - 0.5) * amount])
      }
      const d = seen.get(key) ?? [0, 0, 0]
      pos.setXYZ(i, pos.getX(i) + d[0], pos.getY(i) + d[1], pos.getZ(i) + d[2])
    }
    geometry.computeVertexNormals()
    return geometry
  }

  /** A flat shape from [x, z] points, extruded `depth` upwards from `y`. */
  function slab(points: [number, number][], depth: number, y: number) {
    const shape = new Shape()
    points.forEach(([px, pz], i) => {
      if (i) shape.lineTo(px, -pz)
      else shape.moveTo(px, -pz)
    })
    const geometry = new ExtrudeGeometry(shape, { depth, bevelEnabled: false })
    geometry.rotateX(-Math.PI / 2)
    geometry.translate(0, y, 0)
    return geometry
  }

  /** Points along a circle of radius `r`, for the curved edge of the slab. */
  function arc(r: number, from: number, to: number, steps: number, dx = 0, dz = 0) {
    const out: [number, number][] = []
    for (let i = 0; i <= steps; i++) {
      const t = from + ((to - from) * i) / steps
      out.push([Math.sqrt(r * r - t * t) - dx, t - dz])
    }
    return out
  }

  // ---- the world ----
  const world = new Group()
  scene.add(world)
  const LIFT = 0.06 // how far the truck and stones sit above the road
  const R = 6 // slab radius
  const LANE = 2.4 // z of the road and the truck
  const PARK_X = 1 // x where the truck parks
  const ROAD_X = 7.6 // x where the road end sits when the truck is away
  const RAD = Math.PI / 180

  const turntable = new Group()
  world.add(turntable)
  put(new CylinderGeometry(R, R, 0.16, 80), m.grass, 0, -0.08, 0, turntable).castShadow = false
  put(new CylinderGeometry(R, R - 0.3, 0.7, 80), m.soil, 0, -0.51, 0, turntable)
  const underside = jitter(new ConeGeometry(R - 0.3, 5, 12, 3), 0.8, 7)
  underside.rotateX(Math.PI)
  put(underside, m.rock, 0, -0.86 - 2.5, 0, turntable)

  function tree(x: number, z: number, scale: number, leaves: Material) {
    const g = new Group()
    g.position.set(x, 0, z)
    g.scale.set(scale * 1.05, scale, scale * 1.05)
    turntable.add(g)
    put(new CylinderGeometry(0.1, 0.14, 0.8, 7), m.trunk, 0, 0.4, 0, g)
    put(new ConeGeometry(0.7, 1.5, 8), leaves, 0, 1.25, 0, g)
    put(new ConeGeometry(0.58, 1.4, 8), leaves, 0, 2, 0, g)
    put(new ConeGeometry(0.44, 1.3, 8), leaves, 0, 2.75, 0, g)
  }
  {
    const rand = rng(42)
    for (let i = 0; i < 13; i++) {
      const x = -4.8 + i * 0.8
      const edge = Math.abs(x) / 4.8
      tree(x, 0.38, (1.62 - edge * edge * 0.3) * (0.94 + rand() * 0.12), i % 2 ? m.leaf : m.leaf2)
    }
    for (let i = 0; i < 12; i++) {
      const x = -4.4 + i * 0.8
      const edge = Math.abs(x) / 4.8
      tree(x, -0.38, (1.62 - edge * edge * 0.3) * (0.94 + rand() * 0.12), i % 2 ? m.leaf2 : m.leaf)
    }
    for (let i = -5; i <= 5; i++) {
      put(
        jitter(new IcosahedronGeometry(0.6, 1), 0.14, 20 + i),
        m.hedge,
        i * 1.04,
        0.42,
        0,
        turntable,
      ).scale.set(1, 0.9, 1.5)
    }
  }

  // Stones: where they lie along the edge, and the slots they take in the wall.
  const STONES = 11
  const STONE_R = 0.34
  const polar = (radius: number, deg: number, y: number) =>
    new Vector3(radius * Math.cos(deg * RAD), y, radius * Math.sin(deg * RAD))
  const stoneRest = Array.from({ length: STONES }, (_, i) =>
    i < 6
      ? polar(5.3 + (i % 2 ? 0.04 : -0.03), 130 - i * 7.35, 0.27)
      : polar(5.3, 130 - (i - 5.5) * 7.35, 0.73),
  )
  const wallSlots = (
    [
      [-1.25, 2.04, 0],
      [-1.6, 1.62, 0.28],
      [-0.9, 1.62, 0.28],
      [-1.6, 1.62, -0.28],
      [-0.9, 1.62, -0.28],
      [-1.95, 1.18, 0.3],
      [-1.25, 1.18, 0.3],
      [-0.55, 1.18, 0.3],
      [-1.95, 1.18, -0.3],
      [-1.25, 1.18, -0.3],
      [-0.55, 1.18, -0.3],
    ] as const
  ).map(([x, y, z]) => new Vector3(x, y, z))

  function house(parent: Object3D) {
    const g = new Group()
    g.position.set(-3, 0, 2.6)
    parent.add(g)
    box(2.2, 1.25, 1.7, m.wall, 0, 0.625, 0, g)
    const gable = new Shape()
    gable.moveTo(-1.02, 0)
    gable.lineTo(1.02, 0)
    gable.lineTo(0, 0.78)
    gable.closePath()
    const roof = new ExtrudeGeometry(gable, { depth: 2.5, bevelEnabled: false })
    roof.rotateY(Math.PI / 2)
    roof.translate(-1.25, 0, 0)
    put(roof, m.roof, 0, 1.25, 0, g)
    box(2.24, 0.07, 1.74, m.trim, 0, 1.24, 0, g)
    box(0.03, 0.82, 0.46, m.trim, 1.11, 0.5, 0, g)
    box(0.035, 0.3, 0.3, m.glass, 1.115, 0.66, 0, g)
    for (const x of [-0.5, 0.5]) {
      box(0.52, 0.5, 0.03, m.trim, x, 0.74, 0.855, g)
      box(0.4, 0.38, 0.035, m.glass, x, 0.74, 0.86, g)
      box(0.03, 0.38, 0.04, m.trim, x, 0.74, 0.862, g)
    }
    box(0.42, 0.14, 0.9, m.step, 1.33, 0.07, 0, g)
    box(0.22, 0.26, 0.74, m.step, 1.23, 0.13, 0, g)
    box(0.16, 0.5, 0.16, m.roof, -0.55, 1.95, -0.3, g)
  }

  // Two gardens on the two sides of the turntable.
  const gardens = [0, 1].map((side) => {
    const g = new Group()
    g.rotation.y = side * Math.PI
    turntable.add(g)
    const rand = rng(100 + side)
    const z0 = LANE - 0.9
    const z1 = LANE + 0.9
    const paving = slab([[-1.5, z0], ...arc(R - 0.01, z0, z1, 16), [-1.5, z1]], 0.06, 0)
    const uv = paving.attributes.uv
    if (uv) for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 1.1, uv.getY(i) * 1.1)
    put(paving, mat(0xffffff, { map: pavingTexture }), 0, 0, 0, g).castShadow = false
    house(g)
    const stones = stoneRest.map((_, i) => {
      const grey = 0.5 + rand() * 0.14
      const stone = put(
        jitter(new IcosahedronGeometry(STONE_R, 1), 0.13, 300 + side * 10 + i),
        mat(new Color(grey, grey * 1.02, grey), { flatShading: true }),
        0,
        0,
        0,
        g,
      )
      stone.rotation.y = rand() * 6.28
      return stone
    })
    const plants = (
      [
        [-3.82, 3.66, 0.4],
        [0.3, 5.3, 0.38],
        [-2.75, 3.7, 0.24],
        [-2.1, 4, 0.24],
        [-1.05, 4.4, 0.24],
      ] as const
    ).map(([x, z, size], i) => {
      const plant = new Group()
      plant.position.set(x, 0, z)
      g.add(plant)
      put(jitter(new IcosahedronGeometry(1, 1), 0.3, 400 + i), m.bush, 0, 0.75, 0, plant).scale.set(
        1,
        0.8,
        1,
      )
      if (i > 2) put(new SphereGeometry(0.28, 8, 6), m.flower, 0.3, 1.45, 0.2, plant)
      plant.userData.size = size
      return plant
    })
    return { stones, plants }
  })

  // The road piece the truck arrives on.
  const road = new Group()
  world.add(road)
  {
    const z0 = LANE - 1.15
    const z1 = LANE + 1.15
    const edge = 1.8
    const outline: [number, number][] = [
      ...arc(R + 0.02, z1, z0, 16, ROAD_X, LANE),
      [edge, z0 - LANE],
      [edge, z1 - LANE],
    ]
    put(slab(outline, 0.1, -0.1), m.road, 0, 0, 0, road)
    put(slab(outline, 0.6, -0.7), m.soil, 0, 0, 0, road)
  }
  const roadRock = jitter(new ConeGeometry(1.5, 1.6, 7, 2), 0.35, 9)
  roadRock.rotateX(Math.PI)
  put(roadRock, m.rock, 0.4, -0.7 - 0.8, 0, road).scale.set(1.1, 1, 0.7)

  // The crane truck.
  const truck = new Group()
  world.add(truck)
  box(4.2, 0.18, 0.7, m.dark, -0.2, 0.62, 0, truck)
  box(2.45, 0.1, 1.34, m.blue, -1.075, 0.8, 0, truck)
  box(2.45, 0.08, 1.3, m.white, -1.075, 0.88, 0, truck)
  for (const z of [-0.63, 0.63]) box(2.45, 0.34, 0.05, m.white, -1.075, 1.07, z, truck)
  box(0.05, 0.34, 1.3, m.white, -2.3, 1.07, 0, truck)
  put(
    new PlaneGeometry(1.76, 0.22),
    mat(0xffffff, { map: phoneTexture, roughness: 0.55 }),
    -1.075,
    1.08,
    0.668,
    truck,
  ).castShadow = false
  for (let i = 0; i < 5; i++) box(0.04, 0.95, 0.04, m.dark, 0.15, 1.38, -0.6 + i * 0.3, truck)
  for (const y of [1.2, 1.55, 1.84]) box(0.04, 0.04, 1.24, m.dark, 0.15, y, 0, truck)

  const cabShape = new Shape()
  ;(
    [
      [0.72, 0.74],
      [1.88, 0.74],
      [1.88, 1.36],
      [1.8, 1.94],
      [1.68, 2],
      [0.72, 2],
    ] as const
  ).forEach(([x, y], i) => {
    if (i) cabShape.lineTo(x, y)
    else cabShape.moveTo(x, y)
  })
  const cab = new ExtrudeGeometry(cabShape, {
    depth: 1.22,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.05,
    bevelSegments: 3,
  })
  cab.translate(0, 0, -0.61)
  put(cab, m.white, 0, 0, 0, truck)
  box(0.03, 0.56, 1.14, m.glass, 1.895, 1.66, 0, truck).rotation.z = 0.137
  box(0.14, 0.06, 1.26, m.dark, 1.86, 2, 0, truck)
  box(0.04, 0.38, 1, m.dark, 1.935, 1.06, 0, truck)
  box(0.16, 0.2, 1.36, m.grey, 1.9, 0.7, 0, truck)
  for (const z of [-0.5, 0.5]) box(0.03, 0.1, 0.22, m.lamp, 1.985, 0.7, z, truck)
  for (const z of [-0.76, 0.76]) box(0.06, 0.26, 0.1, m.dark, 1.82, 1.62, z, truck)
  box(0.62, 0.42, 0.02, m.glass, 1.4, 1.66, -0.665, truck)
  box(0.5, 0.04, 0.9, m.dark, 1.2, 2.06, 0, truck)
  for (const z of [-0.35, 0.35]) box(0.12, 0.09, 0.12, m.amber, 1.2, 2.12, z, truck)
  box(0.7, 0.98, 0.02, m.dark, 1.42, 1.36, 0.655, truck).castShadow = false

  const door = new Group()
  door.position.set(1.78, 0, 0.67)
  truck.add(door)
  box(0.72, 1, 0.035, m.white, -0.36, 1.36, 0, door)
  box(0.56, 0.4, 0.04, m.glass, -0.36, 1.62, 0.003, door)
  put(
    new PlaneGeometry(0.58, 0.29),
    mat(0xffffff, { map: logoTexture, roughness: 0.55 }),
    -0.36,
    1.16,
    0.02,
    door,
  ).castShadow = false
  box(0.1, 0.03, 0.02, m.dark, -0.62, 1.38, 0.025, door)

  put(new CylinderGeometry(0.2, 0.2, 0.75, 14), m.grey, 0.35, 0.5, 0.42, truck).rotation.z =
    Math.PI / 2
  const wheels: Group[] = []
  for (const x of [-1.8, -1.05, 1.25]) {
    for (const z of [-0.52, 0.52]) {
      const wheel = new Group()
      wheel.position.set(x, 0.36, z)
      truck.add(wheel)
      put(new CylinderGeometry(0.36, 0.36, 0.26, 22), m.dark, 0, 0, 0, wheel).rotation.x =
        Math.PI / 2
      put(new CylinderGeometry(0.17, 0.17, 0.28, 12), m.grey, 0, 0, 0, wheel).rotation.x =
        Math.PI / 2
      box(0.2, 0.04, 0.29, m.dark, 0, 0, 0, wheel)
      wheels.push(wheel)
      box(0.86, 0.05, 0.26, m.dark, x, 0.79, z * 0.98, truck)
    }
  }

  // The crane: a column, two boom sections, and a hook on a cable.
  const craneBase = new Vector3(0.42, 1.5, 0)
  const BOOM1 = 2.95
  const BOOM2 = 2.85
  box(0.3, 0.72, 0.3, m.blue2, craneBase.x, 1.14, 0, truck)
  box(0.2, 0.2, 1.3, m.blue2, craneBase.x, 0.84, 0, truck)
  const craneTurn = new Group()
  craneTurn.position.copy(craneBase)
  truck.add(craneTurn)
  const boom1 = new Group()
  craneTurn.add(boom1)
  box(BOOM1, 0.22, 0.22, m.blue, BOOM1 / 2, 0, 0, boom1)
  box(BOOM1 * 0.6, 0.09, 0.09, m.grey, BOOM1 * 0.42, -0.17, 0, boom1)
  const boom2 = new Group()
  craneTurn.add(boom2)
  box(BOOM2 * 0.62, 0.18, 0.18, m.blue, BOOM2 * 0.31, 0, 0, boom2)
  box(BOOM2 * 0.5, 0.12, 0.12, m.blue2, BOOM2 * 0.75, 0, 0, boom2)
  put(new SphereGeometry(0.17, 12, 10), m.dark, 0, 0, 0, craneTurn)
  const elbow = put(new SphereGeometry(0.15, 12, 10), m.dark, 0, 0, 0, craneTurn)
  const cable = put(new CylinderGeometry(0.025, 0.025, 1, 6), m.dark, 0, 0, 0, world)
  const hook = new Group()
  world.add(hook)
  box(0.2, 0.14, 0.2, m.dark, 0, 0, 0, hook)
  for (const side of [-1, 1])
    box(0.07, 0.46, 0.26, m.red, side * 0.27, -0.2, 0, hook).rotation.z = side * 0.5
  const HOOK_DROP = 0.44 // hook to the middle of a stone
  const STONE_HALF = 0.5

  // The dog, Hekla.
  const dog = new Group()
  world.add(dog)
  dog.scale.setScalar(1.25)
  const dogBody = new Group()
  dog.add(dogBody)
  const blob = (
    r: number,
    material: Material,
    x: number,
    y: number,
    z: number,
    parent: Object3D,
    sx = 1,
    sy = 1,
    sz = 1,
  ) => {
    const mesh = put(new SphereGeometry(r, 14, 10), material, x, y, z, parent)
    mesh.scale.set(sx, sy, sz)
    return mesh
  }
  blob(0.2, m.fur, 0, 0.3, 0, dogBody, 1.7, 1, 1)
  blob(0.15, m.white, 0.2, 0.27, 0, dogBody, 1, 1.05, 0.95)
  const head = new Group()
  head.position.set(0.27, 0.44, 0)
  dogBody.add(head)
  blob(0.15, m.fur, 0.06, 0.07, 0, head)
  blob(0.075, m.white, 0.19, 0.03, 0, head, 1.3, 0.85, 0.9)
  blob(0.03, m.nose, 0.28, 0.045, 0, head)
  for (const z of [-0.08, 0.08]) {
    put(new ConeGeometry(0.05, 0.13, 6), m.fur, 0.02, 0.24, z, head).rotation.x = z * 2.5
    blob(0.018, m.nose, 0.17, 0.11, z * 0.8, head)
  }
  const tail = new Group()
  tail.position.set(-0.3, 0.42, 0)
  dogBody.add(tail)
  put(new TorusGeometry(0.1, 0.045, 7, 12, Math.PI * 1.4), m.fur2, 0, 0.1, 0, tail).rotation.z =
    -0.3
  const legGeometry = new CylinderGeometry(0.04, 0.04, 1, 7)
  const frontLegs = [-0.09, 0.09].map((z) => put(legGeometry, m.white, 0.2, 0.1, z, dog))
  const hindLegs = [-0.09, 0.09].map((z) => put(legGeometry, m.fur, -0.22, 0.1, z, dog))

  // ---- the timeline (seconds within one half of the loop) ----
  const WALL_START = 5.6 // the crane starts on the first stone
  const PER_STONE = 1.5
  const WALL_DONE = WALL_START + PER_STONE * STONES
  const DOG_IN = 5.3
  const DOG_OUT = 23.1
  const TRUCK_LEAVES = 24.8
  const SLAB_TURNS = 27.6

  const lifted = (v: Vector3, dy: number) => new Vector3(v.x, v.y + dy, v.z)
  const slotPosition = (i: number) => {
    const slot = wallSlots[i] ?? new Vector3()
    return new Vector3(PARK_X + slot.x, slot.y + LIFT, LANE + slot.z)
  }
  const craneRest = (x: number) => new Vector3(x - 0.9, 2.7, LANE)
  /** Where the hook is at each moment: over a stone, down, up, across, down at the wall slot. */
  const hookKeys: [number, Vector3][] = [[WALL_START, craneRest(PARK_X)]]
  for (let i = 0; i < STONES; i++) {
    const t0 = WALL_START + PER_STONE * i
    const slot = lifted(slotPosition(i), HOOK_DROP)
    const rest = lifted(stoneRest[i] ?? new Vector3(), HOOK_DROP)
    const clearance = 3.05
    hookKeys.push(
      [t0 + 0.28, slot],
      [t0 + 0.5, new Vector3(slot.x, clearance, slot.z)],
      [t0 + 0.92, new Vector3(rest.x, clearance, rest.z)],
      [t0 + 1.24, rest],
      [t0 + 1.45, lifted(rest, 0.8)],
    )
  }
  hookKeys.push([WALL_DONE + 0.8, craneRest(PARK_X)])
  function hookAt(t: number, truckX: number) {
    const first = hookKeys[0]
    const last = hookKeys[hookKeys.length - 1]
    if (!first || !last || t <= first[0] || t >= last[0]) return craneRest(truckX)
    for (let i = 0; i < hookKeys.length - 1; i++) {
      const a = hookKeys[i]
      const b = hookKeys[i + 1]
      if (a && b && t < b[0]) return a[1].clone().lerp(b[1], smooth((t - a[0]) / (b[0] - a[0])))
    }
    return craneRest(truckX)
  }

  /** Where the road piece is: slides in at the start, and out again when the truck leaves. */
  const roadX = (t: number) =>
    t < 3
      ? ROAD_X + 14 * (1 - smooth(t / 3))
      : t < TRUCK_LEAVES + 2
        ? ROAD_X
        : ROAD_X + 14 * Math.pow(clamp01((t - TRUCK_LEAVES - 2) / 2.6), 2)
  const truckX = (t: number) =>
    t < 3
      ? roadX(t)
      : t < 5
        ? lerp(ROAD_X, PARK_X, smooth((t - 3) / 2))
        : t < TRUCK_LEAVES
          ? PARK_X
          : t < TRUCK_LEAVES + 2
            ? lerp(PARK_X, ROAD_X, smooth((t - TRUCK_LEAVES) / 2))
            : roadX(t)
  const doorAngle = (t: number) =>
    1.45 *
    (smooth((t - 5.02) / 0.3) -
      smooth((t - 6) / 0.3) +
      smooth((t - DOG_OUT - 0.6) / 0.3) -
      smooth((t - DOG_OUT - 1.45) / 0.25))

  // The dog: jumps out of the cab, trots to its spot, sits and watches, then goes back.
  const cabSeat = new Vector3(PARK_X + 1.4, 0.95 + LIFT, LANE + 0.5)
  const ground = new Vector3(PARK_X + 0.9, 0, LANE + 1.45)
  const spot = new Vector3(1.75, 0, 4.35)
  const lookAtPoint = new Vector3(-1.5, 0, 4.9)
  const yawBetween = (a: Vector3, b: Vector3) => Math.atan2(-(b.z - a.z), b.x - a.x)
  interface DogState {
    p: Vector3
    yaw: number
    sit: number
    hop: number
  }
  function dogAt(t: number): DogState | null {
    if (t < DOG_IN || t > DOG_OUT + 1.4) return null
    const state: DogState = { p: spot.clone(), yaw: yawBetween(spot, lookAtPoint), sit: 1, hop: 0 }
    const move = (from: Vector3, to: Vector3, k: number, arc: number) => {
      state.p.lerpVectors(from, to, k)
      state.p.y += arc * 4 * k * (1 - k)
      state.yaw = yawBetween(from, to)
      state.sit = 0
    }
    if (t < DOG_IN + 0.55) move(cabSeat, ground, (t - DOG_IN) / 0.55, 0.55)
    else if (t < DOG_IN + 1.35) {
      const k = (t - DOG_IN - 0.55) / 0.8
      move(ground, spot, smooth(k), 0)
      state.p.y = 0.16 * Math.abs(Math.sin(k * Math.PI * 2))
    } else if (t < DOG_IN + 1.75) {
      const k = smooth((t - DOG_IN - 1.35) / 0.4)
      state.yaw = lerp(yawBetween(ground, spot), yawBetween(spot, lookAtPoint) - 2 * Math.PI, k)
      state.sit = k
    } else if (t < DOG_OUT) {
      state.hop =
        Math.max(0, Math.sin((t - WALL_DONE - 0.2) * 9)) *
        (t > WALL_DONE + 0.2 && t < WALL_DONE + 0.9 ? 0.2 : 0)
    } else if (t < DOG_OUT + 0.2) state.sit = 1 - smooth((t - DOG_OUT) / 0.2)
    else if (t < DOG_OUT + 0.9) {
      const k = (t - DOG_OUT - 0.2) / 0.7
      move(spot, ground, smooth(k), 0)
      state.p.y = 0.16 * Math.abs(Math.sin(k * Math.PI * 2))
    } else move(ground, cabSeat, (t - DOG_OUT - 0.9) / 0.5, 0.6)
    return state
  }

  const lookTarget = new Vector3()

  /** Poses everything for time `time` (seconds, wrapping every 2 × LOOP) and draws it. */
  function draw(time: number) {
    const turn = Math.floor(time / LOOP)
    const t = time - turn * LOOP

    world.position.y = 0.12 * Math.sin(time * 0.8)
    world.rotation.z = 0.008 * Math.sin(time * 0.55)
    turntable.rotation.y = Math.PI * (turn + smooth((t - SLAB_TURNS) / (LOOP - SLAB_TURNS - 0.4)))

    const rx = roadX(t)
    const tx = truckX(t)
    road.position.set(rx, 0.06, LANE)
    truck.position.set(tx, LIFT, LANE)
    for (const wheel of wheels) wheel.rotation.z = -(tx - rx) / 0.36
    door.rotation.y = doorAngle(t)
    const working = smooth((t - WALL_START) / 0.5) * (1 - smooth((t - WALL_DONE - 0.8) / 0.5))
    m.amber.emissiveIntensity = 0.1 + working * (0.2 + 1.7 * (0.5 + 0.5 * Math.sin(time * 5)))

    const hookPos = hookAt(t, tx)
    gardens.forEach((garden, side) => {
      const active = (turn + side) % 2 === 0
      garden.stones.forEach((stone, i) => {
        let size = 1
        const rest = stoneRest[i] ?? new Vector3()
        if (active) {
          const t0 = WALL_START + PER_STONE * i
          const slot = wallSlots[i] ?? new Vector3()
          if (t < t0 + 0.28) stone.position.set(tx + slot.x, slot.y + LIFT, LANE + slot.z)
          else if (t < t0 + 1.24) stone.position.set(hookPos.x, hookPos.y - HOOK_DROP, hookPos.z)
          else stone.position.copy(rest)
        } else {
          size = 1 - smooth((t - 9 - i * 0.12) / 1.4)
          stone.position.copy(rest)
          stone.position.y = rest.y * size
        }
        stone.scale.set(size, 0.82 * size, size)
        stone.visible = size > 0.001
      })
      garden.plants.forEach((plant, i) => {
        const popAt = WALL_DONE + 0.1 + i * 0.14
        const grow = active
          ? t > popAt
            ? backOut((t - popAt) / 0.7)
            : 0
          : 1 - smooth((t - 9 - i * 0.2) / 1.4)
        plant.scale.setScalar(Math.max(1e-4, grow * (plant.userData.size as number)))
        plant.visible = grow > 0.001
      })
    })

    // Crane: two-bone reach from the column to the hook.
    const hookHeight = Math.max(hookPos.y + STONE_HALF, 2.8)
    const dx = hookPos.x - (tx + craneBase.x)
    const dy = hookHeight - craneBase.y - LIFT
    const dz = hookPos.z - LANE
    const flat = Math.hypot(dx, dz)
    const reach = Math.min(
      BOOM1 + BOOM2 - 0.02,
      Math.max(Math.abs(BOOM1 - BOOM2) + 0.05, Math.hypot(flat, dy)),
    )
    craneTurn.rotation.y = Math.atan2(-dz, dx)
    const shoulder =
      Math.atan2(dy, flat) +
      Math.acos(
        Math.min(
          1,
          Math.max(-1, (BOOM1 * BOOM1 + reach * reach - BOOM2 * BOOM2) / (2 * BOOM1 * reach)),
        ),
      )
    const ex = BOOM1 * Math.cos(shoulder)
    const ey = BOOM1 * Math.sin(shoulder)
    boom1.rotation.z = shoulder
    boom2.position.set(ex, ey, 0)
    elbow.position.set(ex, ey, 0)
    boom2.rotation.z = Math.atan2(dy - ey, flat - ex)
    hook.position.copy(hookPos)
    cable.position.set(hookPos.x, (hookPos.y + hookHeight) / 2, hookPos.z)
    cable.scale.y = hookHeight - hookPos.y

    // Dog.
    const d = dogAt(t)
    dog.visible = Boolean(d)
    if (d) {
      dog.position.set(d.p.x, d.p.y + d.hop + 0.01, d.p.z)
      dog.rotation.y = d.yaw
      const tilt = 0.55 * d.sit
      const cos = Math.cos(tilt)
      const sin = Math.sin(tilt)
      const rot = (x: number, y: number): [number, number] => [x * cos - y * sin, x * sin + y * cos]
      let lowest = Infinity
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2
        lowest = Math.min(lowest, rot(0.34 * Math.cos(a), 0.3 + 0.2 * Math.sin(a))[1])
      }
      const drop = lerp(0, 0.02 - lowest, d.sit)
      dogBody.rotation.z = tilt
      dogBody.position.y = drop
      const [frontX, frontY] = rot(0.2, 0.22)
      const [hindX] = rot(-0.24, 0.16)
      for (const leg of frontLegs) {
        leg.scale.y = frontY + drop
        leg.position.set(frontX, (frontY + drop) / 2, leg.position.z)
      }
      for (const leg of hindLegs) {
        leg.scale.y = lerp(0.2, 0.07, d.sit)
        leg.position.y = leg.scale.y / 2
        leg.position.x = lerp(-0.22, hindX + 0.06, d.sit)
      }
      // Looks at the hook while sitting.
      const toX = hookPos.x - d.p.x
      const toZ = hookPos.z - d.p.z
      const turnTo = Math.atan2(-toZ, toX) - d.yaw
      const wrapped = Math.atan2(Math.sin(turnTo), Math.cos(turnTo))
      head.rotation.y = d.sit * Math.max(-1.1, Math.min(1.1, wrapped))
      head.rotation.z =
        d.sit *
        (Math.max(-0.1, Math.min(0.6, Math.atan2(hookPos.y - 0.8, Math.hypot(toX, toZ)))) - 0.5)
      tail.rotation.y = 0.6 * Math.sin(time * 13)
    }

    // Camera: slow sway; farther away on tall (phone) canvases so the whole slab fits.
    const sway = 0.05 * Math.sin(time * 0.25)
    const distance = 22.5 * Math.max(1, 1.45 / camera.aspect) * zoom
    camera.position.set(
      1.2 + distance * Math.sin(sway) * 0.9,
      0.45 * distance - 1.7,
      0.9 * distance,
    )
    camera.lookAt(lookTarget.set(1.2, -1.6, 0.4))
    renderer.render(scene, camera)
    return t
  }

  // ---- running ----
  let time = opts.start ?? 0
  let last = performance.now()
  let frame = 0
  let first = true
  let active = true
  let disposed = false

  function resize() {
    const width = Math.max(1, canvas.clientWidth)
    const height = Math.max(1, canvas.clientHeight)
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    if (opts.framing) {
      const f = opts.framing(window.innerWidth, window.innerHeight)
      shift = f.shift ?? 0
      zoom = f.zoom ?? 1
      alignRight = f.alignRight
      drop = f.drop ?? 0
      renderer.setPixelRatio(
        Math.min(window.devicePixelRatio || 1, window.innerWidth <= 1100 ? 1.5 : 2),
      )
    }
    const offset = alignRight
      ? 0.5 - alignRight / zoom / camera.aspect
      : camera.aspect > 1.2
        ? shift
        : 0
    if (offset || drop) {
      camera.setViewOffset(width, height, -offset * width, -drop * height, width, height)
    } else camera.clearViewOffset()
    camera.updateProjectionMatrix()
    draw(time)
  }

  function tick(now: number) {
    if (disposed || !active) return
    // The first frame is drawn at exactly `start`, the same as the poster.
    const dt = first ? 0 : Math.min(0.1, (now - last) / 1000)
    last = now
    time = (time + dt) % (2 * LOOP)
    draw(time)
    if (first) {
      first = false
      opts.onFirstFrame?.()
    }
    frame = requestAnimationFrame(tick)
  }

  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()
  last = performance.now()
  frame = requestAnimationFrame(tick)

  return {
    setActive(next) {
      if (disposed || next === active) return
      active = next
      cancelAnimationFrame(frame)
      if (active) {
        last = performance.now()
        frame = requestAnimationFrame(tick)
      }
    },
    dispose() {
      disposed = true
      cancelAnimationFrame(frame)
      observer.disconnect()
      scene.traverse((object) => {
        if (object instanceof Mesh) (object.geometry as BufferGeometry).dispose()
      })
      Object.values(m).forEach((material) => {
        material.dispose()
      })
      textures.forEach((texture) => {
        texture.dispose()
      })
      renderer.dispose()
    },
  }
}
