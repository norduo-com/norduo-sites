import {
  createCmsApi,
  createDevPayRoute,
  createImageRoute,
  createShareRoute,
  createVideoRoute,
  retryTranslations,
  runEnquiryJobs,
  sweepOrphanMedia,
} from '@norduo/cms/server'
import * as Sentry from '@sentry/cloudflare'
import { Hono } from 'hono'
import { createRequestHandler, RouterContextProvider } from 'react-router'

import { cloudflare } from '../app/context'
import { sentryOptions } from '../app/sentry'
import cms from '../cms.config'
import { backupToR2 } from './backup'
import { withPageCache } from './cache'
import { enquiryHooks } from './enquiries'
import { copyMedia } from './media-copy'
import { withRobots } from './robots'
import { shareImage } from './share'

const requestHandler = createRequestHandler(
  () => import('virtual:react-router/server-build'),
  import.meta.env.MODE,
)

const app = new Hono<{ Bindings: Env }>()

// Only berghald.is may be indexed; the pre-launch host and previews send noindex.
app.use('*', async (c, next) => {
  await next()
  c.res = withRobots(c.res, c.req.url, cms.site.url)
})

// Hono turns a thrown error into a 500 itself, so withSentry never sees it; report it here.
app.onError((error, c) => {
  Sentry.captureException(error)
  console.error(error)
  return c.text('Internal Server Error', 500)
})

app.route(
  '/api/cms',
  createCmsApi(cms, {
    enquiries: enquiryHooks,
    shareImage,
    reportError: (error) => void Sentry.captureException(error),
  }),
)

// Local dev and e2e only: billing's card page, until it has an address of its own.
app.route('/__dev/pay', createDevPayRoute())

// Photos at the fixed widths, made from the master and cached at the edge.
app.route('/img', createImageRoute())

// Share images made at publish, from R2.
app.route('/share', createShareRoute())

// Gallery videos as uploaded, with byte ranges for seeking.
app.route('/video', createVideoRoute())

// Public pages: rendered on request, cached at the edge until content changes.
app.all('*', (c) =>
  withPageCache(c.req.raw, c.env, c.executionCtx, (req) => {
    const context = new RouterContextProvider()
    context.set(cloudflare, { env: c.env, ctx: c.executionCtx })
    return requestHandler(req, context)
  }),
)

export default Sentry.withSentry(
  (env: Env) => sentryOptions(env.SENTRY_DSN, env.SENTRY_ENVIRONMENT, env.CF_VERSION_METADATA.id),
  {
    fetch: app.fetch,
    scheduled(controller, env, ctx) {
      // A Sentry cron monitor: it alerts when a run fails, and when a night has no run at all.
      const report = (error: Error) => void Sentry.captureException(error)
      ctx.waitUntil(
        Sentry.withMonitor(
          'berghald-backup',
          // `finally`: the photos are copied even when a table failed; either fails the run.
          () => backupToR2(env, report).finally(() => copyMedia(env, report)),
          {
            schedule: { type: 'crontab', value: controller.cron },
            // Minutes late before a run counts as missed, and minutes before it counts as hung.
            checkinMargin: 60,
            maxRuntime: 15,
          },
        ),
      )
      // After the 00:00 UTC reset of the free AI allowance: translations left pending.
      ctx.waitUntil(retryTranslations(cms, env, { shareImage }))
      // Enquiries: delete past retention, send those whose browser stopped, retry failed ones.
      ctx.waitUntil(runEnquiryJobs(env, enquiryHooks, { reportError: report }))
      // Objects under media/ with no row: abandoned video uploads, half-finished writes.
      ctx.waitUntil(sweepOrphanMedia(env))
    },
  } satisfies ExportedHandler<Env>,
)
