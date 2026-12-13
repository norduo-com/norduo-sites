import type { MediaInfo } from '@norduo/cms'

import { Icon } from '../Icon'
import { Photo } from '../Photo'

export interface StoryBlock {
  type: 'story'
  eyebrow?: string | undefined
  heading?: string | undefined
  lead?: string | undefined
  text?: string | undefined
  button?: { label: string; href: string } | undefined
  images: MediaInfo[]
}

/** A collage of up to three photos beside the company's story. */
export function Story({ block }: { block: StoryBlock }) {
  return (
    <section
      data-block="story"
      className={`grid items-center gap-in ${block.images.length > 0 ? 'md:grid-cols-[1.1fr_1fr]' : ''}`}
    >
      {block.images.length > 0 && (
        <div className="collage" data-reveal="up">
          {block.images.map((m) => (
            <Photo
              key={m.id}
              media={m}
              sizes="(min-width: 768px) 30vw, 50vw"
              className="h-full w-full"
            />
          ))}
        </div>
      )}
      <div className="gap-4 flex flex-col" data-reveal="up" data-reveal-delay="100">
        {block.eyebrow && <p className="eyebrow text-green">{block.eyebrow}</p>}
        {block.heading && <h2 className="h2">{block.heading}</h2>}
        {block.lead && <p className="lead text-muted">{block.lead}</p>}
        {block.text && <p className="text-muted whitespace-pre-line">{block.text}</p>}
        {block.button && (
          <div>
            <a href={block.button.href} className="btn btn-line">
              {block.button.label}
              <Icon name="arrow" size={18} />
            </a>
          </div>
        )}
      </div>
    </section>
  )
}
