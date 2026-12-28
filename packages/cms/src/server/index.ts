import { drizzle } from 'drizzle-orm/d1'
import { type Context, Hono, type MiddlewareHandler } from 'hono'
import { z } from 'zod'

import type { CmsConfig } from '../define'
import { ALT_MAX } from '../media'
import { verifyAccessJwt } from './access'
import type { CmsBindings } from './bindings'
import { bumpContentVersion } from './content-version'
import {
  createDocument,
  deleteDocument,
  getDocument,
  isDocumentType,
  listDocuments,
  saveInput,
  type SaveRow,
  updateDocument,
} from './documents'
import {
  deleteEnquiry,
  type EnquiryHooks,
  finishEnquiry,
  jobRoute,
  putPhoto,
  receiveEnquiry,
  servePhoto,
} from './enquiries'
import { cachedDeepHealth } from './health'
import { deleteMedia, listMedia, mediaUses, setAlt } from './library'
import { isLocked } from './lock'
import { masterFromRaw, type MediaFailure, putRaw, storeBrowserMaster } from './media'
import { getOverview } from './overview'
import { signPreview } from './preview'
import { resetContent } from './reset'
import { guardRunMode, runMode } from './run-mode'
import { makeShareImagesFor, type ShareImageHook } from './share'
import { DEV_USER, mountSubscription } from './subscription'
import {
  fakeTranslator,
  retryPendingTranslations,
  translateDocument,
  type Translator,
  workersAiTranslator,
} from './translate'
import { fieldsOfDocument } from './types'
import { completeVideo, presignVideo, putLocalVideo } from './video'

export { hasMetadata, stripMetadata } from '../metadata'
export type { CmsBindings } from './bindings'
export { contentVersion } from './content-version'
export { type AdminDocument } from './documents'
export {
  deleteEnquiry,
  type EnquiryForm,
  type EnquiryHooks,
  type EnquiryLinks,
  type EnquiryMail,
  escapeHtml,
  type JobPageState,
  type JobPageText,
  runEnquiryJobs,
} from './enquiries'
export { readInvite, requestNewInvite } from './invite'
export { type AdminMedia, type MediaUseRef, type MediaUses } from './library'
export { isLocked, LOCK_HEADER, lockedResponse, siteState } from './lock'
export { createImageRoute, mediaByIds, negotiateFormat } from './media'
export { type Overview } from './overview'
export { grantPreview, PREVIEW_PARAM, type PreviewGrant } from './preview'
export { getPage, getSingleton, listPublished, pageHeaders } from './read'
export { guardRunMode, type RunMode, runMode } from './run-mode'
export {
  createShareRoute,
  makeShareImages,
  makeShareImagesFor,
  type ShareImageHook,
  shareImagePath,
  type ShareRenderInput,
} from './share'
export { sweepOrphanMedia } from './sweep'
export {
  fakeTranslator,
  TRANSLATION_MODELS,
  TranslationError,
  type Translator,
  workersAiTranslator,
} from './translate'
export { createVideoRoute, type VideoTicket } from './video'

export interface CmsHooks {
  /** Replaces the translator picked from the bindings (tests). */
  translator?: Translator
  /** The site's side of `POST /enquiries`. Without it the route is not mounted. */
  enquiries?: EnquiryHooks
  /** Makes a share image for each published locale of the hook's collections (issue #47). */
  shareImage?: ShareImageHook
  /** Where the CMS reports an error it handled itself, e.g. Access certs failing (Sentry). */
  reportError?: (error: unknown) => void
}

/** The translator for this request: the hook's, the fake one, Workers AI, or none. */
function translatorFor(config: CmsConfig, env: CmsBindings, hooks: CmsHooks): Translator | null {
  if (hooks.translator) return hooks.translator
  if (env.TRANSLATOR === 'fake') return fakeTranslator
  return env.AI ? workersAiTranslator(env.AI, config.translation) : null
}

/**
 * Nightly: translates every text still pending, e.g. after the day's free AI allowance ran
 * out (it resets at 00:00 UTC). Call it from the site's `scheduled` handler.
 */
export async function retryTranslations(config: CmsConfig, env: CmsBindings, hooks: CmsHooks = {}) {
  const translate = translatorFor(config, env, hooks)
  if (!translate) return
  const { shareImage } = hooks
  await retryPendingTranslations(
    env.DB,
    config,
    translate,
    (type, slug) => fieldsOfDocument(config, type, slug),
    // A translated title changes the English image's key, so it is made now.
    shareImage &&
      (async (type, slug) => {
        await makeShareImagesFor(config, env, shareImage, { type, slug }, config.site.url)
        await bumpContentVersion(drizzle(env.DB)).run()
      }),
  )
}

/** Keeps the Worker alive for work the response doesn't wait for. */
function afterResponse(c: Context<{ Bindings: CmsBindings }>, work: Promise<unknown>) {
  try {
    c.executionCtx.waitUntil(work)
  } catch {
    // No execution context (a plain app.request in tests): the work still runs.
  }
}

/**
 * Hono app with the CMS API. A site mounts it, e.g. `app.route('/api/cms', createCmsApi(cms))`.
 * Admin routes (/admin/*) sit behind Cloudflare Access. Site loaders read published content
 * with `getPage` and `listPublished` (`read.ts`), so there is no public content route to leak
 * fields. Routes only parse requests and pick responses: documents are read and written in
 * `documents.ts`, Myndasafn in `library.ts`.
 */
export function createCmsApi(config: CmsConfig, hooks: CmsHooks = {}) {
  const app = new Hono<{ Bindings: CmsBindings }>()

  // Tripwire: development mode is refused off localhost, so a build that carries
  // ENVIRONMENT=development still runs as production when it is deployed (docs/architecture.md §13).
  app.use('*', async (c, next) => {
    // `app.request` in tests may pass no bindings at all.
    const env = c.env as CmsBindings | undefined
    if (env) c.env = guardRunMode(env, c.req.url)
    await next()
  })

  const collections = config.collections
  const singletons = config.singletons ?? {}
  const pages = config.pages ?? {}
  const fieldsOf = (type: string, slug: string | null) => fieldsOfDocument(config, type, slug)
  const localeOf = (c: { req: { query: (k: string) => string | undefined } }) =>
    c.req.query('locale') ?? config.site.defaultLocale

  // Shallow by default (the Worker runs); `?deep=1` also reaches D1 and R2, cached for 60 s.
  app.get('/health', (c) => {
    if (c.req.query('deep') !== '1') return c.json({ ok: true, site: config.site.id })
    return cachedDeepHealth(new URL(c.req.url), c.env, (promise) => {
      afterResponse(c, promise)
    })
  })

  // The public writes: the quote form and its photos. Turnstile, signed upload tokens, size
  // limits and the site's own check stand in front of D1, R2 and the mailbox.
  const enquiryHooks = hooks.enquiries
  if (enquiryHooks) {
    // A locked site takes nothing from the form: no enquiry, photo or finish. The signed links
    // in the client's email (photos, Merkja sem verk) keep working.
    const closedWhileLocked: MiddlewareHandler<{ Bindings: CmsBindings }> = async (c, next) => {
      if (await isLocked(c.env.DB)) return c.json({ error: 'Locked' }, 503)
      await next()
    }
    app.post('/enquiries', closedWhileLocked)
    app.put('/enquiries/:id/photos/:n/:kind', closedWhileLocked)
    app.post('/enquiries/:id/finish', closedWhileLocked)

    const background = (c: Context<{ Bindings: CmsBindings }>) => ({
      later: (work: Promise<unknown>) => {
        afterResponse(c, work)
      },
      reportError: hooks.reportError,
    })

    app.post('/enquiries', async (c) => {
      // The form's fields add up to well under 16 KB: refuse anything bigger before parsing it.
      if (Number(c.req.header('content-length') ?? 0) > 16 * 1024)
        return c.json({ error: 'Rejected' }, 413)
      const body: unknown = await c.req.json().catch(() => null)
      const result = await receiveEnquiry(
        c.env,
        enquiryHooks,
        config.site.locales,
        body,
        c.req.header('cf-connecting-ip'),
        new URL(c.req.url).origin,
        background(c),
      )
      if (result.ok) {
        return c.json({ ok: true, id: result.id, uploads: result.uploads, finish: result.finish })
      }
      // `reason` (403 only) is Cloudflare's own error code, e.g. invalid-input-secret.
      return c.json({ error: 'Rejected', reason: result.reason }, result.status)
    })
    app.put('/enquiries/:id/photos/:n/:kind', async (c) => {
      const { id, n, kind } = c.req.param()
      const { status } = await putPhoto(c.env, id, n, kind, c.req.query('t'), c.req.raw)
      return c.body(null, status)
    })
    app.post('/enquiries/:id/finish', async (c) => {
      const finished = await finishEnquiry(
        c.env,
        enquiryHooks,
        c.req.param('id'),
        c.req.query('t'),
        background(c),
      )
      return finished ? c.json({ ok: true }) : c.json({ error: 'Rejected' }, 403)
    })
    app.get('/enquiries/:id/photos/:n/:kind', (c) => {
      const { id, n, kind } = c.req.param()
      return servePhoto(c.env, id, n, kind, c.req.query('sig'))
    })
    app.get('/enquiries/:id/job', (c) =>
      jobRoute(c.env, enquiryHooks, c.req.param('id'), c.req.query('sig'), false),
    )
    app.post('/enquiries/:id/job', (c) =>
      jobRoute(c.env, enquiryHooks, c.req.param('id'), c.req.query('sig'), true),
    )
  }

  // ---------- admin ----------

  app.use('/admin/*', async (c, next) => {
    // Cloudflare Access sits in front of /vefstjorn and /api/cms/admin; the Worker checks its
    // signed token too, so a forged header or a request that bypasses Access gets nowhere.
    // Fails closed: only an explicit "development" skips the check, so a missing or misspelled
    // ENVIRONMENT never opens the admin.
    if (runMode(c.env) === 'production') {
      const { ACCESS_TEAM_DOMAIN: teamDomain, ACCESS_AUD: aud } = c.env
      const email =
        teamDomain && aud
          ? await verifyAccessJwt(
              c.req.header('cf-access-jwt-assertion'),
              { teamDomain, aud },
              hooks.reportError,
            )
          : null
      if (email === null) return c.json({ error: 'Unauthorized' }, 401)
      c.set('userEmail', email)
    } else {
      // No Access locally, so who is signed in is a made-up address.
      c.set('userEmail', c.req.header('x-dev-user') ?? DEV_USER)
    }
    await next()
  })

  mountSubscription(app, config, hooks.reportError)

  // Throws on purpose, to check that the site's error reporting sees Worker errors.
  app.get('/admin/debug/error', () => {
    throw new Error('Vefstjórn test error (GET /admin/debug/error)')
  })

  // Wipes all content, for a local seed (`seed/`). Never outside development.
  app.post('/admin/reset', async (c) => {
    if (runMode(c.env) === 'production') return c.json({ error: 'Not found' }, 404)
    await resetContent(drizzle(c.env.DB), c.env.MEDIA)
    return c.json({ ok: true })
  })

  // Deletes an enquiry and its photos on request (GDPR Art. 17); no UI (docs/ops.md).
  app.delete('/admin/enquiries/:id', async (c) => {
    await deleteEnquiry(c.env, c.req.param('id'))
    return c.json({ ok: true })
  })

  app.get('/admin/config', (c) =>
    c.json({
      site: config.site,
      admin: config.admin ?? {},
      collections: Object.keys(collections),
      singletons: Object.keys(singletons),
      pages: Object.keys(pages),
    }),
  )

  app.get('/admin/overview', async (c) => c.json(await getOverview(drizzle(c.env.DB), config)))

  app.get('/admin/content/:type', async (c) => {
    const type = c.req.param('type')
    if (!isDocumentType(config, type)) return c.json({ error: 'Unknown type' }, 404)
    return c.json(await listDocuments(drizzle(c.env.DB), type, localeOf(c)))
  })

  app.get('/admin/content/:type/:slug', async (c) => {
    const { type, slug } = c.req.param()
    if (!fieldsOf(type, slug)) return c.json({ error: 'Unknown type' }, 404)
    const doc = await getDocument(drizzle(c.env.DB), type, slug, localeOf(c))
    if (!doc) return c.json({ error: 'Not found' }, 404)
    return c.json(doc)
  })

  /**
   * Translates what a save left pending, after the response; a save never waits on it.
   * `?translate=0` leaves the texts pending for the nightly retry (the seed runner uses it).
   */
  function translateLater(
    c: Context<{ Bindings: CmsBindings }>,
    type: string,
    slug: string,
    rows: SaveRow[],
  ) {
    const translate = c.req.query('translate') === '0' ? null : translatorFor(config, c.env, hooks)
    const fields = fieldsOf(type, slug)
    const { shareImage } = hooks
    if (!(translate && fields) && !shareImage) return
    // Translate first, so each locale's share image shows its own title; then make the images.
    const work = (async () => {
      if (translate && fields) {
        await Promise.all(
          rows
            .filter((r) => r.todo.length > 0)
            .map((r) =>
              translateDocument(c.env.DB, translate, {
                type,
                slug,
                fields,
                from: config.site.defaultLocale,
                to: r.locale,
              }),
            ),
        )
      }
      if (shareImage) {
        await makeShareImagesFor(
          config,
          c.env,
          shareImage,
          { type, slug },
          new URL(c.req.url).origin,
        )
        await bumpContentVersion(drizzle(c.env.DB)).run()
      }
    })().catch((error: unknown) => {
      console.warn('after-save work failed', { type, slug, error: String(error) })
    })
    afterResponse(c, work)
  }

  /** The parsed save body, or the 400 to answer with. */
  const readBody = async (c: Context) => {
    const body = saveInput.safeParse(await c.req.json().catch(() => null))
    return body.success ? body.data : { error: 400 as const, issues: z.treeifyError(body.error) }
  }

  app.post('/admin/content/:type', async (c) => {
    const type = c.req.param('type')
    if (!Object.hasOwn(collections, type)) return c.json({ error: 'Unknown collection' }, 404)
    const input = await readBody(c)
    if ('error' in input) return c.json({ error: input.issues }, input.error)
    const saved = await createDocument(drizzle(c.env.DB), config, type, input)
    if ('error' in saved) return c.json({ error: saved.issues ?? 'Unknown type' }, saved.error)
    translateLater(c, type, saved.slug, saved.rows)
    return c.json({ slug: saved.slug, updatedAt: saved.updatedAt }, 201)
  })

  app.put('/admin/content/:type/:slug', async (c) => {
    const { type, slug } = c.req.param()
    if (!fieldsOf(type, slug)) return c.json({ error: 'Unknown type' }, 404)
    const input = await readBody(c)
    if ('error' in input) return c.json({ error: input.issues }, input.error)
    const saved = await updateDocument(drizzle(c.env.DB), config, type, slug, input)
    if ('error' in saved) return c.json({ error: saved.issues ?? 'Unknown type' }, saved.error)
    translateLater(c, type, slug, saved.rows)
    return c.json({ ok: true, updatedAt: saved.updatedAt })
  })

  // A one-hour link token for one draft, for a collection that has a `preview` in its config.
  app.post('/admin/content/:type/:slug/preview', async (c) => {
    const { type, slug } = c.req.param()
    if (!Object.hasOwn(collections, type) || !collections[type]?.preview)
      return c.json({ error: 'Unknown type' }, 404)
    const doc = await getDocument(drizzle(c.env.DB), type, slug, config.site.defaultLocale)
    if (!doc) return c.json({ error: 'Not found' }, 404)
    if (doc.status !== 'draft') return c.json({ error: 'notDraft' }, 409)
    if (!c.env.PREVIEW_SECRET) return c.json({ error: 'noSecret' }, 503)
    return c.json({ token: await signPreview(c.env.PREVIEW_SECRET, type, slug) })
  })

  app.delete('/admin/content/:type/:slug', async (c) => {
    const { type, slug } = c.req.param()
    if (!(await deleteDocument(drizzle(c.env.DB), config, type, slug)))
      return c.json({ error: 'Unknown collection' }, 404)
    return c.json({ ok: true })
  })

  /** A refused upload, logged so Workers Logs show why (the admin only sees a short code). */
  const refused = (
    c: Context,
    route: string,
    { error, status }: MediaFailure,
    detail: Record<string, unknown> = {},
  ) => {
    console.warn('media upload refused', { route, error, status, ...detail })
    return c.json({ error }, status)
  }

  // Photos, one per request: the browser makes the master when it can (see admin/upload.ts).
  app.post('/admin/media', async (c) => {
    const form = await c.req.formData().catch(() => null)
    const file = form?.get('file')
    if (!(file instanceof File)) return c.json({ error: 'noFile' }, 400)
    const result = await storeBrowserMaster(c.env, file)
    if ('status' in result)
      return refused(c, 'master', result, { type: file.type, size: file.size })
    return c.json(result, 201)
  })

  // A HEIC the browser can't decode: the raw file first, then the master in its own request.
  app.post('/admin/media/raw', async (c) => {
    const result = await putRaw(c.env, c.req.raw, c.req.query('filename') ?? 'photo.heic')
    if ('status' in result) return refused(c, 'raw', result)
    return c.json(result, 201)
  })

  app.post('/admin/media/raw/:id', async (c) => {
    const result = await masterFromRaw(c.env, c.req.param('id'))
    if ('status' in result) return refused(c, 'rawMaster', result)
    return c.json(result.media, result.created ? 201 : 200)
  })

  // Videos: a presigned URL first, the browser PUTs the MP4 straight to R2, then the row.
  app.post('/admin/media/video', async (c) => {
    const body = (await c.req.json().catch(() => null)) as { size?: unknown; type?: unknown } | null
    const input = { size: body?.size, type: body?.type }
    const result = await presignVideo(
      c.env,
      input,
      (id, size) => `${c.req.path}/${id}/local?size=${String(size)}`,
    )
    if ('status' in result) return refused(c, 'videoUrl', result, input)
    return c.json(result, 201)
  })

  // Stands in for R2 when there is no S3 token (local dev and tests only).
  app.put('/admin/media/video/:id/local', async (c) => {
    const result = await putLocalVideo(
      c.env,
      c.req.raw,
      c.req.param('id'),
      Number(c.req.query('size')),
    )
    if ('status' in result) return c.json({ error: result.error }, result.status)
    return c.json(result)
  })

  app.post('/admin/media/video/:id', async (c) => {
    const body = ((await c.req.json().catch(() => null)) ?? {}) as Record<string, unknown>
    const result = await completeVideo(c.env, c.req.param('id'), body)
    if ('status' in result) return refused(c, 'video', result)
    return c.json(result.media, result.created ? 201 : 200)
  })

  // ---------- Myndasafn ----------

  app.get('/admin/media', async (c) => c.json(await listMedia(drizzle(c.env.DB))))

  const altInput = z.object({ alt: z.string().trim().max(ALT_MAX) })

  app.patch('/admin/media/:id', async (c) => {
    const body = altInput.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: z.treeifyError(body.error) }, 400)
    if (!(await setAlt(drizzle(c.env.DB), c.req.param('id'), body.data.alt)))
      return c.json({ error: 'notFound' }, 404)
    return c.json({ ok: true })
  })

  app.get('/admin/media/:id/uses', async (c) => {
    const uses = await mediaUses(drizzle(c.env.DB), config, c.req.param('id'))
    if (!uses) return c.json({ error: 'notFound' }, 404)
    return c.json(uses)
  })

  app.delete('/admin/media/:id', async (c) => {
    const result = await deleteMedia(drizzle(c.env.DB), c.env.MEDIA, config, c.req.param('id'), {
      removeFromGalleries: c.req.query('galleries') === 'remove',
    })
    if ('ok' in result) return c.json({ ok: true })
    if (result.error === 'notFound') return c.json({ error: 'notFound' }, 404)
    return c.json(result, 409)
  })

  return app
}
