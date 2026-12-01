import { useReducedMotion } from 'motion/react'
import { useSyncExternalStore } from 'react'

const subscribe = () => () => undefined

/**
 * Whether scroll effects should run: only in the browser after hydration, and not for people
 * who asked for less motion. The server and the first render show the plain page, so
 * nothing is hidden or moved without JavaScript.
 */
export function useAnimated() {
  const reduced = useReducedMotion()
  const hydrated = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  )
  return hydrated && !reduced
}
