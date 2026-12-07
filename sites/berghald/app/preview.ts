import { grantPreview, PREVIEW_PARAM, type PreviewGrant } from '@norduo/cms/server'
import { data } from 'react-router'

/**
 * The grant a request's `?forskodun=` token gives for one document (pass it to `listPublished`
 * as `preview`), or null when the request has no token. A token that is bad, expired or made
 * for another document ends the loader with a 403 and a short message (docs/architecture.md §6).
 */
export async function previewOf(
  request: Request,
  env: Env,
  type: string,
  slug: string,
): Promise<PreviewGrant | null> {
  const token = new URL(request.url).searchParams.get(PREVIEW_PARAM)
  if (token === null) return null
  const grant = await grantPreview(env.PREVIEW_SECRET, token, type, slug)
  if (!grant) {
    // React Router's way to end a loader with a status; it isn't an Error, so Sentry skips it.
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw data('Forskoðunartengillinn er útrunninn eða ógildur.', { status: 403 })
  }
  return grant
}
