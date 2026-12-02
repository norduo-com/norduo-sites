import { useReducedMotion } from 'motion/react'
import { useEffect, useState } from 'react'

const EVERY = 2500

/**
 * The pill under the hero heading: the words roll upwards one at a time. The server and
 * people who asked for less motion see the first word; screen readers get the whole list once.
 */
export function RotatingWords({ words }: { words: readonly string[] }) {
  const reduced = useReducedMotion()
  const [index, setIndex] = useState(0)
  const [snap, setSnap] = useState(false)
  const rolling = words.length > 1 && !reduced

  useEffect(() => {
    if (!rolling) return
    const id = setInterval(() => {
      setSnap(false)
      setIndex((i) => i + 1)
    }, EVERY)
    return () => {
      clearInterval(id)
    }
  }, [rolling])

  // The first word is listed again at the end, so after it has rolled in, jump back to the start.
  const rows = [...words, words[0]]
  return (
    <>
      <span className="sr-only">{words.join(', ')}</span>
      <span className="words" aria-hidden="true">
        <span
          style={{
            transform: `translateY(calc(${String(-Math.min(index, words.length))} * var(--row)))`,
            ...(snap ? { transition: 'none' } : {}),
          }}
          onTransitionEnd={() => {
            if (index < words.length) return
            setSnap(true)
            setIndex(0)
          }}
        >
          {rows.map((word, i) => (
            <span key={i}>{word}</span>
          ))}
        </span>
      </span>
    </>
  )
}
