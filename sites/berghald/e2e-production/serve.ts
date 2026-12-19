import { globSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

import { convertV4MiniflareOptions, Miniflare } from 'miniflare'
import { unstable_getMiniflareWorkerOptions } from 'wrangler'

import { ACCESS_AUD, ACCESS_TEAM, KEY_FILE } from './access'

/*
 * Serves the build as it runs in production: ENVIRONMENT=production from wrangler.jsonc, with
 * no .dev.vars, so the Access check and the page cache are on. Cloudflare Access can't be
 * reached from here, so the only change is where the Worker finds the team's public keys: its
 * outbound fetch for them is answered with a key pair made for this run, and the specs sign
 * their tokens with its private half. The Worker code, config and checks are untouched.
 * Playwright starts it (playwright.production.config.ts) after `pnpm build`.
 */

const root = join(import.meta.dirname, '..')
const state = process.env.E2E_STATE ?? '.wrangler/e2e-production'
const port = Number(process.env.E2E_PORT ?? 4174)

const pair = await crypto.subtle.generateKey(
  {
    name: 'RSASSA-PKCS1-v1_5',
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: 'SHA-256',
  },
  true,
  ['sign', 'verify'],
)
const publicJwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'e2e' }
const privateJwk = { ...(await crypto.subtle.exportKey('jwk', pair.privateKey)), kid: 'e2e' }
await mkdir(dirname(join(root, KEY_FILE)), { recursive: true })
await writeFile(join(root, KEY_FILE), JSON.stringify(privateJwk))

/** A built Worker as Miniflare runs it: its options, with every module of the build. */
function built(configPath: string) {
  const { workerOptions, main } = unstable_getMiniflareWorkerOptions(join(root, configPath))
  if (!main) throw new Error(`${configPath} has no main: run \`pnpm build\` first`)
  const { modulesRules = [], ...options } = workerOptions
  const rootPath = dirname(main)
  const entry = basename(main)
  const files = {
    rootPath,
    modules: [
      { type: 'ESModule' as const, path: entry },
      ...modulesRules.flatMap(({ type, include }) =>
        globSync(include, { cwd: rootPath, exclude: (f) => f === entry }).map((path) => ({
          type,
          path,
        })),
      ),
    ],
  }
  return { options, files }
}

const { options, files } = built('build/server/wrangler.json')
// Built beside the site because of .dev.vars (vite.config.ts); the site's BILLING binding
// reaches it by name.
const billing = built('dist/norduo_billing/wrangler.json')

const mf = new Miniflare(
  convertV4MiniflareOptions({
    // Wrangler (`d1 migrations apply --persist-to`) and the Vite plugin keep it under v3.
    resourcePersistencePath: join(root, state, 'v3'),
    workers: [
      {
        ...options,
        ...files,
        // No remote bindings: Workers AI needs a Cloudflare login. Translation is faked.
        ai: undefined,
        bindings: {
          ...(options.bindings as Record<string, unknown> | undefined),
          // wrangler.jsonc says "production", but the build also carries .dev.vars, which wins.
          ENVIRONMENT: 'production',
          ACCESS_TEAM_DOMAIN: ACCESS_TEAM,
          ACCESS_AUD,
          TRANSLATOR: 'fake',
          PREVIEW_SECRET: 'production-smoke-secret',
        },
        outboundService: (request) =>
          request.url === `https://${ACCESS_TEAM}/cdn-cgi/access/certs`
            ? Response.json({ keys: [{ ...publicJwk, alg: 'RS256', use: 'sig' }] })
            : new Response('Not found', { status: 404 }),
      },
      { ...billing.options, ...billing.files, name: 'norduo-billing' },
    ],
    port,
    host: 'localhost',
  }),
)
await mf.ready
console.log(`Serving build/server in production mode on http://localhost:${String(port)}`)

const stop = () => {
  void mf.dispose().then(() => process.exit(0))
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
