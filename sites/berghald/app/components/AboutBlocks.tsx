import { type MediaInfo, type PageOf } from '@norduo/cms'
import { listPublished, mediaByIds } from '@norduo/cms/server'

import { BlockIcon } from '~/components/BlockIcon'
import { Blocks, renderBlocks, type RenderedBlock } from '~/components/Blocks'
import { Photo } from '~/components/Photo'
import type { BLOCK_ICONS } from '~/content'
import { telHref } from '~/shell'

import cms from '../../cms.config'

type StoredBlock = NonNullable<PageOf<typeof cms, 'about'>['blocks']>[number]
interface Intro {
  eyebrow?: string | undefined
  heading?: string | undefined
}
interface Lead {
  lead?: string | undefined
}

interface Member {
  slug: string
  name: string
  role?: string
  phone?: string
  photo: MediaInfo | null
}
interface Machine {
  slug: string
  name: string
  description?: string
  photo: MediaInfo | null
}

/** The About page's blocks as they go to the browser: photos looked up, collections listed. */
export type AboutBlock =
  | RenderedBlock
  | (Intro &
      Lead & {
        type: 'story'
        text?: string | undefined
        button?: { label: string; href: string } | undefined
        images: MediaInfo[]
      })
  | (Intro & {
      type: 'values'
      items: {
        icon?: (typeof BLOCK_ICONS)[number] | undefined
        title: string
        text?: string | undefined
      }[]
    })
  | (Intro & Lead & { type: 'team'; members: Member[] })
  | (Intro & Lead & { type: 'equipment'; items: Machine[] })

const isType = (type: string) => (b: StoredBlock) => b.type === type

/**
 * Turns the About page's stored blocks into what the page draws. Team and equipment list their
 * published collections; a team member's phone is only included when "Sýna símanúmer á vefnum"
 * is on, so it never reaches the browser otherwise. Other block types go to `renderBlocks`.
 */
export async function loadAboutBlocks(
  db: D1Database,
  blocks: readonly StoredBlock[] = [],
  locale: string,
  marks: Readonly<Record<string, string>>,
  /** Turns a link written in Icelandic ("/verkefni") into the one for the locale being shown. */
  href: (link: string) => string,
): Promise<AboutBlock[]> {
  const [team, equipment] = await Promise.all([
    blocks.some(isType('team'))
      ? listPublished(db, cms, 'team', {
          fields: ['name', 'role', 'phone', 'showPhone', 'photo'],
          locale,
        })
      : [],
    blocks.some(isType('equipment'))
      ? listPublished(db, cms, 'equipment', { fields: ['name', 'description', 'photo'], locale })
      : [],
  ])
  const ids = [
    ...blocks.flatMap((b) =>
      b.type === 'story'
        ? [b.data.image1, b.data.image2, b.data.image3].flatMap((i) => (i ? [i.mediaId] : []))
        : [],
    ),
    ...team.flatMap((m) => (m.data.photo ? [m.data.photo.mediaId] : [])),
    ...equipment.flatMap((m) => (m.data.photo ? [m.data.photo.mediaId] : [])),
  ]
  const media = await mediaByIds(db, ids)
  const photo = (image?: { mediaId: string }) => (image ? (media.get(image.mediaId) ?? null) : null)

  return blocks.flatMap((block): AboutBlock[] => {
    switch (block.type) {
      case 'story': {
        const { image1, image2, image3, button, ...data } = block.data
        const images = [image1, image2, image3].flatMap((i) => photo(i) ?? [])
        // Only a site link or a web, mail or phone address; anything else (`javascript:`) is dropped.
        const link = button?.link
        const safe =
          link !== undefined && (link.startsWith('/') || /^(https?:|mailto:|tel:)/i.test(link))
        return [
          {
            type: 'story',
            ...data,
            button: button?.label && safe ? { label: button.label, href: href(link) } : undefined,
            images,
          },
        ]
      }
      case 'values':
        return [{ type: 'values', ...block.data, items: block.data.items ?? [] }]
      case 'team':
        return [
          {
            type: 'team',
            ...block.data,
            members: team.flatMap(({ slug, data }) =>
              data.name
                ? [
                    {
                      slug,
                      name: data.name,
                      ...(data.role ? { role: data.role } : {}),
                      ...(data.showPhone && data.phone ? { phone: data.phone } : {}),
                      photo: photo(data.photo),
                    },
                  ]
                : [],
            ),
          },
        ]
      case 'equipment':
        return [
          {
            type: 'equipment',
            ...block.data,
            items: equipment.flatMap(({ slug, data }) =>
              data.name
                ? [
                    {
                      slug,
                      name: data.name,
                      ...(data.description ? { description: data.description } : {}),
                      photo: photo(data.photo),
                    },
                  ]
                : [],
            ),
          },
        ]
      default:
        return renderBlocks([block], marks)
    }
  })
}

function BlockIntro({ eyebrow, heading, lead }: Intro & Lead) {
  return (
    <div className="max-w-2xl" data-reveal="up">
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}
      {heading && <h2 className="h2 mt-4">{heading}</h2>}
      {lead && <p className="lead mt-5 text-muted">{lead}</p>}
    </div>
  )
}

/** The About page's blocks, in the order editors set in Vefstjórn. */
export function AboutBlocks({ blocks }: { blocks: readonly AboutBlock[] }) {
  return blocks.map((block, i) => {
    const key = `${block.type}-${String(i)}`
    switch (block.type) {
      case 'story':
        return (
          <section key={key} data-block="story" className="flex flex-col gap-s2">
            {block.images.length > 0 && (
              <div className="md:grid-cols-3 grid gap-grid">
                {block.images.map((m, n) => (
                  <div key={m.id} data-reveal="up" data-reveal-delay={Math.min(n, 3) * 100}>
                    <Photo
                      media={m}
                      sizes="(min-width: 768px) 33vw, 100vw"
                      className="aspect-4/3 w-full rounded-card object-cover"
                    />
                  </div>
                ))}
              </div>
            )}
            <div className="md:grid-cols-2 grid gap-s2">
              <BlockIntro eyebrow={block.eyebrow} heading={block.heading} lead={block.lead} />
              <div
                className="gap-4 flex flex-col items-start"
                data-reveal="up"
                data-reveal-delay="100"
              >
                {block.text && <p className="max-w-prose whitespace-pre-line">{block.text}</p>}
                {block.button && (
                  <a href={block.button.href} className="btn btn-dark">
                    {block.button.label}
                  </a>
                )}
              </div>
            </div>
          </section>
        )
      case 'values':
        return (
          <section key={key} data-block="values" className="flex flex-col gap-s2">
            <BlockIntro eyebrow={block.eyebrow} heading={block.heading} />
            <ul className="md:grid-cols-3 grid gap-grid">
              {block.items.map((item, n) => (
                <li
                  key={`${item.title}-${String(n)}`}
                  className="bg-white rounded-card p-tp"
                  data-reveal="up"
                  data-reveal-delay={Math.min(n, 3) * 100}
                >
                  {item.icon && <BlockIcon name={item.icon} />}
                  <h3 className="mt-4 text-xl">{item.title}</h3>
                  {item.text && <p className="mt-2 text-muted">{item.text}</p>}
                </li>
              ))}
            </ul>
          </section>
        )
      case 'team':
        return (
          <section key={key} data-block="team" className="flex flex-col gap-s2">
            <BlockIntro eyebrow={block.eyebrow} heading={block.heading} lead={block.lead} />
            {block.members.length > 0 && (
              <ul className="md:grid-cols-3 grid gap-grid">
                {block.members.map((m, n) => (
                  <li
                    key={m.slug}
                    className="bg-white rounded-card p-cp"
                    data-reveal="up"
                    data-reveal-delay={Math.min(n, 3) * 100}
                  >
                    {m.photo && (
                      <Photo
                        media={m.photo}
                        alt={m.photo.alt ?? m.name}
                        sizes="(min-width: 768px) 33vw, 100vw"
                        className="mb-4 aspect-4/3 w-full rounded-img object-cover"
                      />
                    )}
                    <div className="px-2 pb-2">
                      <h3 className="text-xl">{m.name}</h3>
                      {m.role && <p className="mt-2 text-muted">{m.role}</p>}
                      {m.phone && (
                        <a href={telHref(m.phone)} className="mt-2 font-medium inline-block">
                          {m.phone}
                        </a>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )
      case 'equipment':
        return (
          <section key={key} data-block="equipment" className="flex flex-col gap-s2">
            <BlockIntro eyebrow={block.eyebrow} heading={block.heading} lead={block.lead} />
            {block.items.length > 0 && (
              <ul className="md:grid-cols-3 grid gap-grid">
                {block.items.map((m, n) => (
                  <li
                    key={m.slug}
                    className="bg-white rounded-card p-cp"
                    data-reveal="up"
                    data-reveal-delay={Math.min(n, 3) * 100}
                  >
                    {m.photo && (
                      <Photo
                        media={m.photo}
                        sizes="(min-width: 768px) 33vw, 100vw"
                        className="mb-4 aspect-4/3 w-full rounded-img object-cover"
                      />
                    )}
                    <div className="px-2 pb-2">
                      <h3 className="text-xl">{m.name}</h3>
                      {m.description && <p className="mt-2 text-muted">{m.description}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )
      default:
        return <Blocks key={key} blocks={[block]} />
    }
  })
}
