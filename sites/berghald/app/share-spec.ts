import { galleryCover, type ShareImageSpec } from '@norduo/cms'

/**
 * What a project's share image shows: its title over its cover photo. Shared by the Worker
 * that draws it (workers/share.ts) and the loader that links it. A project with no cover
 * has no image of its own; its page uses the default one.
 */
export const shareSpec: ShareImageSpec = {
  collections: ['projects'],
  fields: ['title', 'photos'],
  // Bump when workers/share.ts changes how the picture looks.
  version: 'v1',
  describe(data) {
    const title = typeof data.title === 'string' ? data.title.trim() : ''
    const cover = galleryCover(Array.isArray(data.photos) ? data.photos : undefined)
    return title && cover ? { title, coverId: cover.mediaId } : null
  },
}
