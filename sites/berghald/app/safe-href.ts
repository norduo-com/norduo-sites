import { isLink } from '@norduo/cms'

/**
 * A stored link that is safe to put in an `href`, or undefined. `link()` fields refuse anything
 * else on save, but content saved before that is read without a parse (docs/architecture.md),
 * so every renderer of a link field goes through this.
 */
export function safeHref(link: string | undefined): string | undefined {
  const value = link?.trim()
  return value !== undefined && isLink(value) ? value : undefined
}
