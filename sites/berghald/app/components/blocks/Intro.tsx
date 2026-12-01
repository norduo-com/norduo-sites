import { useMotionValueEvent, useScroll } from 'motion/react'
import { useRef, useState } from 'react'

import { Icon } from '../Icon'
import { useAnimated } from '../motion'

export interface IntroBlock {
  type: 'intro'
  eyebrow?: string | undefined
  text: string
  button?: { label: string; href: string } | undefined
}

/** The words of the big text light up one by one as it scrolls through the screen. */
function BigText({ text }: { text: string }) {
  const ref = useRef<HTMLParagraphElement>(null)
  const animated = useAnimated()
  const words = text.split(/\s+/).filter(Boolean)
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 85%', 'end 50%'] })
  // Re-render as the scroll moves; the value is read below, so it is right the moment the
  // effects switch on after hydration, not only after the first scroll.
  const [, setTick] = useState(0)
  useMotionValueEvent(scrollYProgress, 'change', () => {
    setTick((t) => t + 1)
  })
  // Everything is lit until the browser takes over, so the text reads fine without JavaScript.
  const lit = animated ? Math.round(scrollYProgress.get() * words.length) : words.length
  return (
    <p ref={ref} className="bigtext" data-reveal="up" data-reveal-delay="100">
      {words.map((word, i) => (
        <span key={i} data-dim={i >= lit ? '' : undefined}>
          {word}{' '}
        </span>
      ))}
    </p>
  )
}

export function Intro({ block }: { block: IntroBlock }) {
  return (
    <section data-block="intro" className="intro">
      {block.eyebrow && (
        <p className="eyebrow text-green" data-reveal="up">
          {block.eyebrow}
        </p>
      )}
      <BigText text={block.text} />
      {block.button && (
        <a
          href={block.button.href}
          className="btn btn-line"
          data-reveal="up"
          data-reveal-delay="200"
        >
          {block.button.label} <Icon name="arrow" />
        </a>
      )}
    </section>
  )
}
