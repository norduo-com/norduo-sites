import { type CmsConfig, MEDIA_SCREEN, PAGES_SCREEN, SUBSCRIPTION_SCREEN } from '../define'
import type { IconName } from './Icon'

/** A screen's icon in the menu and on Yfirlit: the config's, else one for its kind. */
export function screenIcon(config: CmsConfig, id: string): IconName {
  const chosen = config.admin?.icons?.[id]
  if (chosen) return chosen
  if (id === MEDIA_SCREEN) return 'gallery'
  if (id === PAGES_SCREEN) return 'doc'
  if (id === SUBSCRIPTION_SCREEN) return 'card'
  return Object.hasOwn(config.collections, id) ? 'list' : 'gear'
}
