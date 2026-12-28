/*
 * The super admin and billing running together on this machine, as built, over an in-memory D1
 * holding invented clients. Cloudflare Access can't be reached from here, so billing is pointed
 * at a team of its own: a key pair made for this run answers its certificate fetch, and `token`
 * is signed with it. The Access API it manages users with is a stand-in too, and invite emails
 * go nowhere: Miniflare only writes them down. The Workers' code and checks are the real ones.
 * Nothing here can reach a real database. Used by the dev server (dev.ts) and the e2e server
 * (serve.ts), after a build.
 */
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { type AdminSeed, seedAdminSql } from '@norduo/billing/admin-seed'
import { FAKE_ACCOUNT, FAKE_API, FAKE_TOKEN, fakeAccess } from '@norduo/billing/fake-access'
import { convertV4MiniflareOptions, Miniflare } from 'miniflare'
import { unstable_getMiniflareWorkerOptions } from 'wrangler'

const app = join(import.meta.dirname, '..')
const billing = join(app, '../billing')

const TEAM = 'norduo-local.cloudflareaccess.com'
const AUD = 'local-super-admin'
const SIGNED_IN_AS = 'norduo@example.com'

/** ASCII text, or bytes. */
const base64url = (data: ArrayBuffer | string) =>
  btoa(typeof data === 'string' ? data : String.fromCharCode(...new Uint8Array(data)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')

/** A fake Access team: its public keys, and a token it has signed. */
async function accessTeam() {
  const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }
  const pair = await crypto.subtle.generateKey(
    { ...algorithm, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
    true,
    ['sign', 'verify'],
  )
  const kid = 'local'
  const publicJwk = {
    ...(await crypto.subtle.exportKey('jwk', pair.publicKey)),
    kid,
    alg: 'RS256',
    use: 'sig',
  }
  const now = Math.floor(Date.now() / 1000)
  const unsigned = [
    { alg: 'RS256', kid, typ: 'JWT' },
    {
      iss: `https://${TEAM}`,
      aud: [AUD],
      email: SIGNED_IN_AS,
      iat: now,
      exp: now + 12 * 60 * 60,
    },
  ]
    .map((part) => base64url(JSON.stringify(part)))
    .join('.')
  const signature = await crypto.subtle.sign(
    algorithm.name,
    pair.privateKey,
    new TextEncoder().encode(unsigned),
  )
  return { publicJwk, token: `${unsigned}.${base64url(signature)}` }
}

/** A built Worker as Miniflare runs it: its wrangler options, with the bundle in `dist`. */
function built(config: string, dist: string) {
  const { workerOptions } = unstable_getMiniflareWorkerOptions(config)
  return {
    ...workerOptions,
    rootPath: dist,
    modules: [{ type: 'ESModule' as const, path: 'index.js' }],
    modulesRules: [],
  }
}

async function fill(d1: D1Database, seed: AdminSeed) {
  const migrations = join(billing, 'migrations')
  const files = (await readdir(migrations)).filter((f) => f.endsWith('.sql')).sort()
  const statements: string[] = []
  for (const file of files) {
    statements.push(
      ...(await readFile(join(migrations, file), 'utf8')).split('--> statement-breakpoint'),
    )
  }
  statements.push(...seedAdminSql(seed, new Date().toISOString().slice(0, 10)).split('\n'))
  await d1.batch(
    statements
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => d1.prepare(s)),
  )
}

export async function startLocal({ port, seed }: { port: number; seed: AdminSeed }) {
  const { publicJwk, token } = await accessTeam()
  const admin = built(join(app, 'wrangler.jsonc'), join(app, 'dist/worker'))
  const worker = built(join(billing, 'wrangler.jsonc'), join(billing, 'dist'))
  const access = fakeAccess()
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      workers: [
        { ...admin, name: 'norduo-admin' },
        {
          ...worker,
          name: 'norduo-billing',
          bindings: {
            ACCESS_TEAM_DOMAIN: TEAM,
            ACCESS_AUD: AUD,
            CF_ACCOUNT_ID: FAKE_ACCOUNT,
            ACCESS_API_TOKEN: FAKE_TOKEN,
          },
          outboundService: (request) => {
            if (request.url.startsWith(FAKE_API)) return access.fetch(request)
            return request.url === `https://${TEAM}/cdn-cgi/access/certs`
              ? Response.json({ keys: [publicJwk] })
              : new Response('Not found', { status: 404 })
          },
        },
      ],
      port,
      host: 'localhost',
    }),
  )
  const url = await mf.ready
  // Miniflare's proxy behaves like the Workers binding but isn't constructed by it.
  // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
  const d1: D1Database = await mf.getD1Database('DB', 'norduo-billing')
  await fill(d1, seed)

  const stop = () => {
    void mf.dispose().then(() => process.exit(0))
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  return { url, token }
}
