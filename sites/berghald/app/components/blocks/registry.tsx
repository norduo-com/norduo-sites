import { type MediaInfo, type PageOf, richTextToHtml, type RichTextValue } from '@norduo/cms'
import type { ReactNode } from 'react'

import type cms from '../../../cms.config'
import { safeHref } from '../../safe-href'
import { CookieTable, type CookieTableBlock } from './CookieTable'
import { Equipment, type EquipmentBlock, type Machine } from './Equipment'
import { Feature, type FeatureBlock } from './Feature'
import { Intro, type IntroBlock } from './Intro'
import { QuoteForm, type QuoteFormBlock } from './QuoteForm'
import { type ProjectCard, RecentProjects, type RecentProjectsBlock } from './RecentProjects'
import { Reviews, type ReviewsBlock } from './Reviews'
import { type ServiceCard, ServicesCarousel, type ServicesCarouselBlock } from './ServicesCarousel'
import { type NextStepsBlock, Steps, type StepsBlock } from './Steps'
import { Story, type StoryBlock } from './Story'
import { type Member, Team, type TeamBlock } from './Team'
import { Text, type TextBlock } from './Text'
import { Values, type ValuesBlock } from './Values'

export type StoredBlock = NonNullable<PageOf<typeof cms, 'home'>['blocks']>[number]
type StoredType = StoredBlock['type']

/**
 * A page's blocks as they go to the browser: rich text is turned into HTML on the server, and
 * photos and collection items are looked up. Each one has the `type` of the stored block it
 * comes from, which is also its key in `BLOCKS`.
 */
export type RenderedBlock =
  | TextBlock
  | QuoteFormBlock
  | { type: 'serviceList' }
  | { type: 'projectList' }
  | IntroBlock
  | ServicesCarouselBlock
  | FeatureBlock
  | RecentProjectsBlock
  | StepsBlock
  | NextStepsBlock
  | ReviewsBlock
  | CookieTableBlock
  | StoryBlock
  | ValuesBlock
  | TeamBlock
  | EquipmentBlock

/** Content a block shows from elsewhere, which `loadBlocks` reads when a page has such a block. */
export type Need = 'services' | 'projects' | 'team' | 'equipment'

/** What a block's `load` can use: everything the page's loader looked up for its blocks. */
export interface BlockContext {
  /** The rich text marks of the text block, e.g. `muted`. */
  marks: Readonly<Record<string, string>>
  /** Photos used by blocks, by id (see `blockMediaIds`). */
  media: ReadonlyMap<string, MediaInfo>
  /** A link written in Icelandic ("/um-okkur") in the locale being rendered. */
  href: (link: string) => string
  /** The `id` for a heading, unique on the page (see `uniqueAnchors`). */
  anchor: (heading: string) => string
  /** The services on the home page, in season order. */
  services: readonly ServiceCard[]
  projects: readonly ProjectCard[]
  team: readonly Member[]
  equipment: readonly Machine[]
  paths: { services: string; projects: string }
}

/** Where a block is drawn: the page decides which parts of itself are slots. */
export interface RenderOptions {
  /** What a block that lists a collection (Þjónustulisti, Verkefnalisti) stands for on its page. */
  slots: { serviceList?: ReactNode; projectList?: ReactNode }
  /** Inside a `.prose` column (privacy, cookies), which styles text blocks itself. */
  inProse: boolean
}

type RenderedOf<T extends StoredType> = Extract<RenderedBlock, { type: T }>

/** One block type: how its stored fields become what the browser gets, and how that is drawn. */
interface BlockEntry<T extends StoredType> {
  /** The collections `load` reads from the context. */
  needs?: readonly Need[]
  /** A running text block: on the privacy and cookie pages it sits in the text column. */
  prose?: true
  /** An empty array leaves the block out. */
  load: (block: Extract<StoredBlock, { type: T }>, ctx: BlockContext) => RenderedOf<T>[]
  render: (block: RenderedOf<T>, options: RenderOptions) => ReactNode
}

/** Rich text as one string, for blocks that style it themselves. */
function plainText(value: RichTextValue = []): string {
  return value
    .map((b) =>
      ('items' in b
        ? b.items.map((i) => i.map((c) => c.text).join(''))
        : [b.children.map((c) => c.text).join('')]
      ).join(' '),
    )
    .join(' ')
}

/** A link styled as a button; left out when it has no text or its link isn't safe. */
function button(ctx: BlockContext, b: { label?: string; link?: string } | undefined) {
  const target = safeHref(b?.link)
  return b?.label && target ? { label: b.label, href: ctx.href(target) } : undefined
}

/**
 * Every block type a page can hold. This is the one place to add a block: the type must also
 * be in `cms.config.ts`, and TypeScript fails here until it has an entry. Every page draws its
 * blocks through this table (`loadBlocks`, `Blocks`), so a block works on any page its config
 * allows. A block that shows photos needs nothing for them: they are found through its
 * `image()` fields (`blockMediaIds`).
 */
export const BLOCKS: { [T in StoredType]: BlockEntry<T> } = {
  text: {
    prose: true,
    load: ({ data }, ctx) => [
      {
        type: 'text',
        ...(data.heading ? { id: ctx.anchor(data.heading) } : {}),
        heading: data.heading,
        html: richTextToHtml(data.body ?? [], ctx.marks),
      },
    ],
    render: (block, { inProse }) => <Text block={block} inProse={inProse} />,
  },
  cookieTable: {
    prose: true,
    load: ({ data }, ctx) => [
      {
        type: 'cookieTable',
        ...(data.heading ? { id: ctx.anchor(data.heading) } : {}),
        heading: data.heading,
      },
    ],
    render: (block) => <CookieTable block={block} />,
  },
  quoteForm: {
    load: ({ data }) => [{ type: 'quoteForm', ...data }],
    render: (block) => <QuoteForm block={block} />,
  },
  serviceList: {
    load: () => [{ type: 'serviceList' }],
    render: (_, { slots }) => slots.serviceList,
  },
  projectList: {
    load: () => [{ type: 'projectList' }],
    render: (_, { slots }) => slots.projectList,
  },
  intro: {
    load: ({ data }, ctx) => {
      const text = plainText(data.body)
      return text
        ? [{ type: 'intro', eyebrow: data.eyebrow, text, button: button(ctx, data.button) }]
        : []
    },
    render: (block) => <Intro block={block} />,
  },
  servicesCarousel: {
    needs: ['services'],
    // Hidden while no service is marked "Sýna á forsíðu".
    load: ({ data }, ctx) =>
      ctx.services.length
        ? [
            {
              type: 'servicesCarousel',
              ...data,
              href: ctx.paths.services,
              services: [...ctx.services],
            },
          ]
        : [],
    render: (block) => <ServicesCarousel block={block} />,
  },
  feature: {
    load: ({ data }, ctx) => {
      const { image, items, buttons, dark, ...text } = data
      return [
        {
          type: 'feature',
          ...text,
          items: (items ?? []).map((i) => i.item),
          image: (image && ctx.media.get(image.mediaId)) ?? null,
          dark: dark === true,
          buttons: (buttons ?? []).flatMap((b) => button(ctx, b) ?? []),
        },
      ]
    },
    render: (block) => <Feature block={block} />,
  },
  recentProjects: {
    // The cards name the services of each project.
    needs: ['projects', 'services'],
    load: ({ data }, ctx) =>
      ctx.projects.length
        ? [
            {
              type: 'recentProjects',
              ...data,
              href: ctx.paths.projects,
              projects: [...ctx.projects],
            },
          ]
        : [],
    render: (block) => <RecentProjects block={block} />,
  },
  steps: {
    load: ({ data }) => (data.steps?.length ? [{ type: 'steps', ...data, steps: data.steps }] : []),
    render: (block) => <Steps block={block} />,
  },
  nextSteps: {
    load: ({ data }) =>
      data.steps?.length ? [{ type: 'nextSteps', ...data, steps: data.steps }] : [],
    render: (block) => <Steps block={block} />,
  },
  // Hidden until a review is added.
  reviews: {
    load: ({ data }) =>
      data.items?.length ? [{ type: 'reviews', ...data, items: data.items }] : [],
    render: (block) => <Reviews block={block} />,
  },
  story: {
    load: ({ data }, ctx) => {
      const { image1, image2, image3, button: link, ...text } = data
      const images = [image1, image2, image3].flatMap((i) => (i && ctx.media.get(i.mediaId)) ?? [])
      return [{ type: 'story', ...text, button: button(ctx, link), images }]
    },
    render: (block) => <Story block={block} />,
  },
  values: {
    load: ({ data }) => [{ type: 'values', ...data, items: data.items ?? [] }],
    render: (block) => <Values block={block} />,
  },
  team: {
    needs: ['team'],
    load: ({ data }, ctx) => [{ type: 'team', ...data, members: [...ctx.team] }],
    render: (block) => <Team block={block} />,
  },
  equipment: {
    needs: ['equipment'],
    load: ({ data }, ctx) => [{ type: 'equipment', ...data, items: [...ctx.equipment] }],
    render: (block) => <Equipment block={block} />,
  },
}

/**
 * The entry of a stored or rendered block. Each entry takes the blocks of its own type, which
 * the block's `type` has picked, so the lookup is cast once here instead of at every use.
 */
export function entryOf(type: StoredType) {
  return BLOCKS[type] as unknown as {
    needs?: readonly Need[]
    prose?: true
    load: (block: StoredBlock, ctx: BlockContext) => RenderedBlock[]
    render: (block: RenderedBlock, options: RenderOptions) => ReactNode
  }
}
