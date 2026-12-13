import { motion, useMotionValueEvent, useScroll } from 'motion/react'
import { type CSSProperties, useRef, useState } from 'react'

import { BlockIcon } from '../BlockIcon'
import { useAnimated } from '../motion'

interface StepsContent {
  eyebrow?: string | undefined
  heading?: string | undefined
  steps: { icon?: string | undefined; title: string; text?: string | undefined }[]
}

export interface StepsBlock extends StepsContent {
  type: 'steps'
}

/** Next steps for the thank-you hero: a numbered row on the green box, no icons or rail. */
export interface NextStepsBlock extends StepsContent {
  type: 'nextSteps'
}

/** The process in numbered steps; a line fills in along them as the page scrolls past. */
export function Steps({ block }: { block: StepsBlock | NextStepsBlock }) {
  const ref = useRef<HTMLDivElement>(null)
  const animated = useAnimated()
  const [progress, setProgress] = useState(0)
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 60%', 'end 55%'] })
  useMotionValueEvent(scrollYProgress, 'change', setProgress)
  const last = Math.max(1, block.steps.length - 1)
  if (block.type === 'nextSteps') {
    return (
      <ol data-block="steps" className="next">
        {block.steps.map((step, i) => (
          <li key={i}>
            <small>{String(i + 1).padStart(2, '0')}</small>
            <b>{step.title}</b>
            {step.text && <p>{step.text}</p>}
          </li>
        ))}
      </ol>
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
