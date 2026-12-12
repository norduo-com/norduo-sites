import type { MediaInfo } from '@norduo/cms'

import { Photo } from '../Photo'
import { SectionHead } from './SectionHead'

export interface Machine {
  slug: string
  name: string
  description?: string
  photo: MediaInfo | null
}

export interface EquipmentBlock {
  type: 'equipment'
  eyebrow?: string | undefined
  heading?: string | undefined
  lead?: string | undefined
  items: Machine[]
}

/** The published machines (Tæki), in a dark box. */
export function Equipment({ block }: { block: EquipmentBlock }) {
  return (
    <section data-block="equipment" className="bg-ink text-white rounded-box p-in">
      <SectionHead
        eyebrow={block.eyebrow}
        heading={block.heading}
        lead={block.lead}
        leadClass="max-w-md"
        dark
      />
      {block.items.length > 0 && (
        <ul className="tool-grid">
          {block.items.map((m, n) => (
            <li
              key={m.slug}
              className="gap-2 bg-white/6 pb-6 flex flex-col rounded-card p-cp"
              data-reveal="up"
              data-reveal-delay={Math.min(n, 3) * 100}
            >
              {m.photo && (
                <Photo
                  media={m.photo}
                  sizes="(min-width: 768px) 25vw, 100vw"
                  className="mb-2 aspect-4/3 w-full rounded-img object-cover"
                />
              )}
              <h3 className="px-1.5 text-xl">{m.name}</h3>
              {m.description && <p className="px-1.5 text-white/70 text-[15px]">{m.description}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
