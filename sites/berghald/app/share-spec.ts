import { galleryCover, type ShareImageSpec } from '@norduo/cms'

/**
 * What a project's share image shows: its cover, title and category (the names of its
 * services). Shared by the Worker that draws it (workers/share.ts) and the loader that links
 * it. A project with no cover has no image of its own.
 */
export const shareSpec: ShareImageSpec = {
  collections: ['projects'],
  fields: ['title', 'photos', 'services'],
  labels: { field: 'services', collection: 'services', from: 'name' },
  // Bump when workers/share.ts changes how the picture looks (v2: the card layout).
  version: 'v2',
  describe(data, names) {
    const title = typeof data.title === 'string' ? data.title.trim() : ''
    const cover = galleryCover(Array.isArray(data.photos) ? data.photos : undefined)
    if (!title || !cover) return null
    const label = names.slice(0, 2).join(' · ')
    return { title, coverId: cover.mediaId, ...(label ? { label } : {}) }
  },
}
