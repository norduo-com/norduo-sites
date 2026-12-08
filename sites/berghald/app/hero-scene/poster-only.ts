/** What the browser tells us before we decide to download three. */
export interface Environment {
  reducedMotion: boolean
  connection?: { saveData?: boolean; effectiveType?: string } | undefined
  hasWebGL: boolean
}

/**
 * True when the hero stays on its poster and three is never downloaded: the visitor asked for
 * less motion, is on Save-Data or a 2g connection, or the browser has no WebGL.
 */
export function posterOnly(env: Environment): boolean {
  if (env.reducedMotion || !env.hasWebGL) return true
  const c = env.connection
  return Boolean(c?.saveData) || c?.effectiveType === '2g' || c?.effectiveType === 'slow-2g'
}

/** Reads the real browser. Only call it in the browser, after hydration. */
export function readEnvironment(): Environment {
  const nav = navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string }
  }
  return {
    reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    connection: nav.connection,
    hasWebGL: hasWebGL(),
  }
}

function hasWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl')
    if (!gl) return false
    // Hand the throwaway context back: browsers cap the number of live ones.
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return true
  } catch {
    return false
  }
}
