import { motion, useMotionValueEvent, useScroll } from 'motion/react'
import { type CSSProperties, useRef, useState } from 'react'

import { BlockIcon } from '../BlockIcon'
import { useAnimated } from '../motion'

export interface StepsBlock {
  type: 'steps'
  eyebrow?: string | undefined
  heading?: string | undefined
  /** Next steps: plain cards, with no icons, numbers or rail. */
  plain?: boolean | undefined
  steps: { icon?: string | undefined; title: string; text?: string | undefined }[]
}

/** The process in numbered steps; a line fills in along them as the page scrolls past. */
export function Steps({ block }: { block: StepsBlock }) {
  const ref = useRef<HTMLDivElement>(null)
  const animated = useAnimated()
  const [progress, setProgress] = useState(0)
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 60%', 'end 55%'] })
  useMotionValueEvent(scrollYProgress, 'change', setProgress)
  const last = Math.max(1, block.steps.length - 1)
  if (block.plain) {
    return (
      <section data-block="steps" className="flex flex-col gap-s2">
        <div className="max-w-2xl" data-reveal="up">
          {block.eyebrow && <p className="eyebrow text-green">{block.eyebrow}</p>}
          {block.heading && <h2 className="h2 mt-4">{block.heading}</h2>}
        </div>
        <ol className="md:grid-cols-3 grid gap-grid">
          {block.steps.map((step, i) => (
            <li
              key={i}
              className="bg-white rounded-card p-tp"
              data-reveal="up"
              data-reveal-delay={Math.min(i, 3) * 100}
            >
              <h3 className="text-xl">{step.title}</h3>
              {step.text && <p className="mt-2 text-muted">{step.text}</p>}
            </li>
          ))}
        </ol>
      </section>
    )
  }
  return (
    <section data-block="steps">
      <div className="sechead">
        <div>
          {block.eyebrow && <p className="eyebrow text-green">{block.eyebrow}</p>}
          <h2 className="h2">{block.heading}</h2>
        </div>
      </div>
      <div
        ref={ref}
        className="steps"
        style={{ '--n': Math.max(1, block.steps.length) } as CSSProperties}
      >
        <div className="rail" aria-hidden="true">
          <motion.i style={animated ? { scaleX: scrollYProgress } : { scaleX: 0 }} />
        </div>
        {block.steps.map((step, i) => (
          <div
            key={i}
            className="step"
            data-reached={animated && progress > 0 && progress >= i / last - 0.02 ? '' : undefined}
            data-reveal="up"
            data-reveal-delay={Math.min(i, 3) * 100}
          >
            <span className="ico">
              <BlockIcon name={step.icon} />
            </span>
            <span className="n">{String(i + 1).padStart(2, '0')}</span>
            <h3>{step.title}</h3>
            {step.text && <p>{step.text}</p>}
          </div>
        ))}
      </div>
    </section>
  )
}
