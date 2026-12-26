/*
 * Local dev only: the state picker on Vefstjórn › Áskrift reseeds billing's local database
 * through a route on the Vite dev server. The route exists only while `vite dev` runs
 * (`apply: 'serve'`), in a checkout with .dev.vars, so no build, preview or deploy has it.
 * docs/ops.md, Billing.
 */
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

import type { Plugin } from 'vite'

/*
 * Billing's seed states. Not imported from @norduo/billing/seed: Vite loads this file for its
 * config in plain Node, which can't read that package's TypeScript. billing-dev.test.ts checks
 * the two lists match.
 */
export const DEV_STATES = ['active', 'noCard', 'failed1', 'failed3', 'locked', 'ended'] as const
export type DevState = (typeof DEV_STATES)[number]
const isDevState = (value: string): value is DevState => DEV_STATES.some((s) => s === value)

export const DEV_SEED_PATH = '/__dev/billing-seed'
/** The picker sends it, so a page on another site can't make a browser reseed (it can't set it). */
export const DEV_SEED_HEADER = 'x-dev-billing'

export interface DevSeedRequest {
  method?: string
  url?: string
  headers: Record<string, string | string[] | undefined>
}

export interface DevSeedResponse {
  status: number
  body: unknown
}

/**
 * GET lists the states and the one seeded last by this server; POST `?state=` reseeds. Only
 * one reseed runs at a time.
 */
export function createDevSeed(seed: (state: DevState) => Promise<void>) {
  let current: DevState | null = null
  let busy = false

  return async function handle(req: DevSeedRequest): Promise<DevSeedResponse> {
    if (req.method === 'GET') return { status: 200, body: { states: DEV_STATES, current } }
    if (req.method !== 'POST') return { status: 405, body: { error: 'Method not allowed' } }
    if (!req.headers[DEV_SEED_HEADER]) return { status: 403, body: { error: 'Forbidden' } }

    const state = new URL(req.url ?? '/', 'http://localhost').searchParams.get('state') ?? ''
    if (!isDevState(state)) return { status: 400, body: { error: 'Unknown state' } }
    if (busy) return { status: 409, body: { error: 'Already seeding' } }

    busy = true
    try {
      await seed(state)
      current = state
      return { status: 200, body: { states: DEV_STATES, current } }
    } catch (error) {
      console.warn('billing seed', error instanceof Error ? error.message : String(error))
      return { status: 500, body: { error: 'Seeding failed' } }
    } finally {
      busy = false
    }
  }
}

const run = promisify(execFile)

/** The route as a Vite plugin. `persistTo` is where the dev server keeps its local data. */
export function billingDevStates({ persistTo }: { persistTo: string }): Plugin {
  const site = fileURLToPath(new URL('..', import.meta.url))
  // The same script as `pnpm billing:seed`, so the dev server and the CLI can't disagree. It
  // runs apart from the server, on the same files: the local D1 is read per request.
  const handle = createDevSeed(async (state) => {
    await run(`${site}node_modules/.bin/tsx`, ['scripts/billing-local.ts', state, persistTo], {
      cwd: site,
    })
  })

  return {
    name: 'billing-dev-states',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(DEV_SEED_PATH, (req, res) => {
        void handle(req).then(({ status, body }) => {
          res.statusCode = status
          res.setHeader('content-type', 'application/json')
          res.end(JSON.stringify(body))
        })
      })
    },
  }
}
