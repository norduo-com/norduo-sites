// @vitest-environment node
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { keepPreviousAssets } from './keep-previous-assets'

const dirs: string[] = []
const servers: Server[] = []

/** A built client folder with these /assets files; each file's content is its name. */
function build(...names: string[]) {
  const client = mkdtempSync(join(tmpdir(), 'assets-'))
  dirs.push(client)
  mkdirSync(join(client, 'assets'))
  for (const name of names) writeFileSync(join(client, 'assets', name), name)
  return client
}

/** Serves a client folder, as the live site does once it is deployed. */
async function serve(client: string) {
  const server = createServer((req, res) => {
    const path = join(client, req.url ?? '')
    if (!existsSync(path)) {
      res.writeHead(404).end()
      return
    }
    res.end(readFileSync(path))
  })
  servers.push(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`
}

/** Runs the script on a build that is about to replace `live`. */
async function deploy(client: string, live: string) {
  const warnings: string[] = []
  const kept = await keepPreviousAssets(await serve(live), client, (w) => warnings.push(w))
  return { kept: kept.sort(), warnings }
}

const has = (client: string, name: string) => existsSync(join(client, 'assets', name))

afterEach(() => {
  for (const server of servers.splice(0)) server.close()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('keep-previous-assets', () => {
  it('deploys the build as it is when the live site has no manifest yet', async () => {
    const first = build('root-a.css')
    const { kept, warnings } = await deploy(first, build())
    expect(kept).toEqual([])
    expect(warnings).toEqual([expect.stringContaining('404')])
  })

  it("keeps the live build's files for one deploy", async () => {
    const first = build('root-a.css', 'entry-a.js', 'font.woff2')
    await deploy(first, build())

    const second = build('root-b.css', 'entry-b.js', 'font.woff2')
    expect((await deploy(second, first)).kept).toEqual(['entry-a.js', 'root-a.css'])
    expect(readFileSync(join(second, 'assets/entry-a.js'), 'utf8')).toBe('entry-a.js')

    const third = build('root-c.css', 'entry-c.js', 'font.woff2')
    expect((await deploy(third, second)).kept).toEqual(['entry-b.js', 'root-b.css'])
    expect(has(third, 'entry-a.js')).toBe(false)
  })

  // A re-run of a deploy, or a change to the Worker only.
  it('still keeps the older files when the live build has the same files', async () => {
    const first = build('entry-a.js')
    await deploy(first, build())
    const second = build('entry-b.js')
    await deploy(second, first)

    const again = build('entry-b.js')
    expect((await deploy(again, second)).kept).toEqual(['entry-a.js'])
  })

  it('can run twice on one build without keeping files longer', async () => {
    const first = build('entry-a.js')
    await deploy(first, build())
    const second = build('entry-b.js')
    await deploy(second, first)
    await deploy(second, first)

    const third = build('entry-c.js')
    expect((await deploy(third, second)).kept).toEqual(['entry-b.js'])
  })

  it('leaves source maps out', async () => {
    const first = build('entry-a.js', 'entry-a.js.map')
    await deploy(first, build())
    expect((await deploy(build('entry-b.js'), first)).kept).toEqual(['entry-a.js'])
  })

  it('skips a file that is missing or changed, and keeps the rest', async () => {
    const first = build('gone-a.js', 'changed-a.js', 'fine-a.js')
    await deploy(first, build())
    rmSync(join(first, 'assets/gone-a.js'))
    writeFileSync(join(first, 'assets/changed-a.js'), '<html>Just a moment…</html>')

    const second = build('entry-b.js')
    const { kept, warnings } = await deploy(second, first)
    expect(kept).toEqual(['fine-a.js'])
    expect(has(second, 'changed-a.js')).toBe(false)
    expect(warnings).toHaveLength(2)
  })

  it('writes nothing outside assets/', async () => {
    const live = build()
    writeFileSync(
      join(live, 'asset-manifest.json'),
      JSON.stringify({ files: { '../escaped.js': 'x' }, previous: {} }),
    )
    const next = build('entry-b.js')
    expect((await deploy(next, live)).kept).toEqual([])
    expect(existsSync(join(next, 'escaped.js'))).toBe(false)
  })

  it('does not fail the deploy when the live site is unreachable', async () => {
    const next = build('entry-b.js')
    const warnings: string[] = []
    // Port 1 refuses connections.
    await expect(
      keepPreviousAssets('http://127.0.0.1:1', next, (w) => warnings.push(w)),
    ).resolves.toEqual([])
    expect(warnings).toHaveLength(1)
    expect(existsSync(join(next, 'asset-manifest.json'))).toBe(true)
  })
})
