import { motion, useScroll, useTransform } from 'motion/react'
import { useTranslation } from 'react-i18next'

import { HeroScene } from '~/hero-scene/HeroScene'

import { Icon } from './Icon'
import { useAnimated } from './motion'
import { RotatingWords } from './RotatingWords'
import { SiteNav } from './SiteNav'

/** How far the page scrolls while the hero shrinks and fades. */
const SPAN = [0, 800]

/**
 * The home page's header box: the menu, then the heading and the rotating words at the
 * bottom. The green panel is the poster the 3D animation will play over (a later ticket), so
 * the page needs no JavaScript to look finished. Scrolling shrinks the box and lifts its text.
 */
export function Hero({
  eyebrow,
  heading,
  lead,
  wordsLead,
  words,
  phone,
}: {
  eyebrow: string
  heading: string
  lead?: string | undefined
  wordsLead?: string | undefined
  words: readonly string[]
  /** Painted on the truck in the 3D scene. */
  phone?: string | undefined
}) {
  const { t } = useTranslation('site')
  const animated = useAnimated()
  const { scrollY } = useScroll()
  const scale = useTransform(scrollY, SPAN, [1, 0.94])
  const lift = useTransform(scrollY, SPAN, [0, -140])
  const fade = useTransform(scrollY, [0, 500], [1, 0])
  const sceneZoom = useTransform(scrollY, SPAN, [1, 1.18])
  const sceneDrift = useTransform(scrollY, SPAN, [0, 40])
  const footFade = useTransform(scrollY, [0, 320], [1, 0])
  return (
    <header className="px-g pt-g">
      <motion.div
        className="bg-panel hero text-white relative isolate overflow-hidden rounded-box pb-in"
        style={animated ? { scale } : undefined}
      >
        <motion.div
          className="inset-0 pointer-events-none absolute -z-10"
          style={animated ? { scale: sceneZoom, y: sceneDrift } : undefined}
        >
          <HeroScene phone={phone} />
        </motion.div>
        <SiteNav />
        <div className="hero-body">
          <motion.div style={animated ? { y: lift, opacity: fade } : undefined}>
            <p className="font-normal text-[15px] tracking-[0.12em] uppercase">{eyebrow}</p>
            <h1 className="text-[clamp(42px,5.4vw,80px)] leading-[1.04]">{heading}</h1>
            {lead && <p className="lead text-white/80">{lead}</p>}
            {words.length > 0 && (
              <div className="words-row">
                {wordsLead && <span>{wordsLead}</span>}
                <RotatingWords words={words} />
              </div>
            )}
          </motion.div>
        </div>
        <motion.div className="hero-foot" style={animated ? { opacity: footFade } : undefined}>
          <a href="#main" className="scrolldown gap-3 font-normal flex items-center">
            <span className="round">
              <Icon name="down" />
            </span>
            {t('home.scrollDown')}
          </a>
        </motion.div>
      </motion.div>
    </header>
  )
}
