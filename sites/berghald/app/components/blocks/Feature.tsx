import type { MediaInfo } from '@norduo/cms'
import { motion, useScroll, useTransform } from 'motion/react'
import { useRef } from 'react'

import { Icon } from '../Icon'
import { useAnimated } from '../motion'
import { Photo } from '../Photo'

export interface FeatureBlock {
  type: 'feature'
  eyebrow?: string | undefined
  heading?: string | undefined
  text?: string | undefined
  items: string[]
  image: MediaInfo | null
  dark: boolean
  buttons: { label: string; href: string }[]
}

/** A big box with a text, a list of tags and a photo (Berghald: the crane truck). */
export function Feature({ block }: { block: FeatureBlock }) {
  const ref = useRef<HTMLDivElement>(null)
  const animated = useAnimated()
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end start'] })
  // The box grows into place as it arrives; the photo drifts against the scroll.
  const scale = useTransform(scrollYProgress, [0, 0.3], [0.88, 1])
  const drift = useTransform(scrollYProgress, [0, 1], ['-6%', '4%'])
  return (
    <section data-block="feature">
      <motion.div
        ref={ref}
        className={`feature ${block.dark ? 'feature-dark' : ''}`}
        style={animated ? { scale } : undefined}
      >
        <div className="txt">
          {block.eyebrow && <p className="eyebrow">{block.eyebrow}</p>}
          {block.heading && <h2 className="h2">{block.heading}</h2>}
          {block.text && <p className="lead">{block.text}</p>}
          {block.items.length > 0 && (
            <ul>
              {block.items.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          )}
          {block.buttons.length > 0 && (
            <div className="gap-3 mt-2 flex flex-wrap">
              {block.buttons.map((button, i) => (
                <a
                  key={i}
                  href={button.href}
                  className={`btn ${i > 0 ? 'btn-line' : block.dark ? 'btn-acc' : 'btn-dark'}`}
                >
                  {button.href.startsWith('tel:') && <Icon name="phone" />}
                  {button.label}
                </a>
              ))}
            </div>
          )}
        </div>
        {block.image && (
          <div className="ph">
            <motion.div style={animated ? { y: drift } : undefined} className="size-full">
              <Photo media={block.image} sizes="(min-width: 1100px) 50vw, 100vw" />
            </motion.div>
          </div>
        )}
      </motion.div>
    </section>
  )
}
