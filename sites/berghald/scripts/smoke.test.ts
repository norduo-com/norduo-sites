// @vitest-environment node
import { spawn } from 'node:child_process'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

const script = join(import.meta.dirname, 'smoke.sh')
const servers: Server[] = []

interface Site {
  /** The build the home page links to, per request: the n-th one gets the n-th, then the last. */
  pages?: string[]
  /** The build whose /assets files exist. */
  deployed?: string
  cacheControl?: string
  missingStatus?: number
  /** Assets answer 200, then the connection drops before the whole file is sent. */
  truncated?: boolean
  /** Whether the home page is a cache hit from the second request on. */
  edgeCache?: boolean
  /** The cache-control of a cache hit, if it differs. */
  hitCacheControl?: string
  /** The home page is a 503 with these headers, as on a locked site. */
  unavailable?: Record<string, string>
  healthStatus?: number
}

async function serve({
  pages = ['new'],
  deployed = 'new',
  cacheControl = 'private, no-cache',
  missingStatus = 404,
  truncated = false,
  edgeCache = true,
  hitCacheControl = cacheControl,
  unavailable,
  healthStatus = 200,
}: Site = {}) {
  let served = 0
  const server = createServer((req, res) => {
    if (req.url === '/api/cms/health?deep=1') {
      res.writeHead(healthStatus)
      res.end()
      return
    }
    if (req.url === '/' && unavailable) {
      res.writeHead(503, unavailable)
      res.end('closed')
      return
    }
    if (req.url === '/') {
      const hit = edgeCache && served > 0
      const build = pages[Math.min(served++, pages.length - 1)] ?? ''
      res.writeHead(200, {
        'cache-control': hit ? hitCacheControl : cacheControl,
        ...(hit && { 'cf-cache-status': 'HIT' }),
      })
      res.end(
        `<link rel="stylesheet" href="/assets/root-${build}.css"/>` +
          `<script>import("/assets/entry-${build}.js")</script>`,
      )
      return
    }
    const exists = req.url?.startsWith('/assets/') && req.url.includes(`-${deployed}.`)
    if (exists && truncated) {
      res.writeHead(200, { 'content-length': '100' })
      res.write('half', () => res.destroy())
      return
    }
    res.writeHead(exists ? 200 : missingStatus)
    res.end()
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`
}

/** Not spawnSync: the server above answers from this process. */
function smoke(base: string) {
  const child = spawn('bash', [script, base], {
    env: { ...process.env, SMOKE_ATTEMPTS: '3', SMOKE_RETRY_DELAY: '0', SMOKE_HIT_DELAY: '0' },
  })
  let output = ''
  child.stdout.on('data', (chunk) => (output += String(chunk)))
  child.stderr.on('data', (chunk) => (output += String(chunk)))
  return new Promise<{ status: number | null; output: string }>((resolve) =>
    child.on('close', (status) => {
      resolve({ status, output })
    }),
  )
}

afterEach(() => {
  for (const server of servers.splice(0)) server.close()
})

// Each case runs bash and curl against a server, which can take seconds on a busy machine.
describe('smoke.sh', { timeout: 30_000 }, () => {
  it('passes a home page whose assets all exist', async () => {
    const result = await smoke(await serve())
    expect(result.status).toBe(0)
    expect(result.output).toContain('200 /assets/entry-new.js')
  })

  it('passes once the previous version stops answering during a rollout', async () => {
    const result = await smoke(await serve({ pages: ['old', 'old', 'new'] }))
    expect(result.output).toContain('404 /assets/entry-old.js')
    expect(result.output).toContain('200 /assets/entry-new.js')
    expect(result.status).toBe(0)
  })

  it('fails when the home page keeps linking assets that are gone', async () => {
    const result = await smoke(await serve({ pages: ['old'] }))
    expect(result.status).toBe(1)
    expect(result.output).toContain('failed after 3 attempts')
  })

  it('fails when an asset is cut off after its 200', async () => {
    const result = await smoke(await serve({ truncated: true }))
    expect(result.status).toBe(1)
    expect(result.output).toContain('000 /assets/entry-new.js')
  })

  it('fails when browsers may keep the home page', async () => {
    const result = await smoke(await serve({ cacheControl: 'public, max-age=86400' }))
    expect(result.status).toBe(1)
    expect(result.output).toContain('public, max-age=86400')
  })

  // A zone setting can rewrite the header on cache hits only.
  it('fails when only the cached home page may be kept by browsers', async () => {
    const result = await smoke(await serve({ hitCacheControl: 'public, max-age=14400' }))
    expect(result.status).toBe(1)
    expect(result.output).toContain('public, max-age=14400')
  })

  it('fails when the home page never comes from the edge cache', async () => {
    const result = await smoke(await serve({ edgeCache: false }))
    expect(result.status).toBe(1)
    expect(result.output).toContain('/ never came from the edge cache')
  })

  const locked = { 'x-site-locked': '1', 'x-robots-tag': 'noindex' }

  it('passes a locked site whose health check is fine', async () => {
    const result = await smoke(await serve({ unavailable: locked }))
    expect(result.output).toContain('200 /api/cms/health?deep=1')
    expect(result.status).toBe(0)
  })

  it('fails a locked site that cannot reach its data', async () => {
    const result = await smoke(await serve({ unavailable: locked, healthStatus: 503 }))
    expect(result.status).toBe(1)
  })

  it('fails a locked site whose closed page may be indexed', async () => {
    const result = await smoke(await serve({ unavailable: { 'x-site-locked': '1' } }))
    expect(result.status).toBe(1)
    expect(result.output).toContain('may be indexed')
  })

  it('fails a 503 that is not the lock', async () => {
    const result = await smoke(await serve({ unavailable: { 'x-robots-tag': 'noindex' } }))
    expect(result.status).toBe(1)
    expect(result.output).not.toContain('the site is locked')
  })

  it('fails when an unknown URL is not a 404', async () => {
    const result = await smoke(await serve({ missingStatus: 200 }))
    expect(result.status).toBe(1)
    expect(result.output).toContain('200 /smoke-test-missing-page')
  })
})
