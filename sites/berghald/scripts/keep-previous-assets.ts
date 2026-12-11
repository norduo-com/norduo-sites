/**
 * Runs just before `wrangler deploy`, which replaces every static file. The live build's hashed
 * /assets files are still asked for after that: by pages already open, and for a few seconds by
 * pages the previous Worker version serves (#154). So they are downloaded from the live site into
 * the new build. Each build lists its own files in /asset-manifest.json, which is how the next
 * deploy knows what to download. Downloaded files aren't listed as its own, so they last one
 * deploy (as long as each deploy starts from a fresh build folder, as CI's does).
 *
 * What can't be downloaded is left out with a warning, and the deploy goes on.
 *
 *   tsx scripts/keep-previous-assets.ts <live site URL>
 */
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const MANIFEST = 'asset-manifest.json'

/** /assets file name → SHA-256 of its content. */
type Files = Record<string, string>

interface Manifest {
  /** The build's own files. */
  files: Files
  /** The ones it kept from the build before. */
  previous: Files
}

// Flat names only, so nothing the site lists is written outside assets/. No source maps.
const ASSET_NAME = /^[^./\\][^/\\]*(?<!\.map)$/

const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex')

const names = (files: Files) => Object.keys(files).sort().join()

function parse(json: string): Manifest {
  const { files, previous } = JSON.parse(json) as Partial<Manifest>
  if (!files || !previous) throw new Error(`${MANIFEST} has no file lists`)
  return { files, previous }
}

async function download(url: string): Promise<Buffer> {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) })
  if (!response.ok) throw new Error(`${String(response.status)} from ${url}`)
  return Buffer.from(await response.arrayBuffer())
}

/** Adds the live build's files to the build in `client`; returns the names added. */
export async function keepPreviousAssets(
  site: string,
  client: string,
  warn: (message: string) => void,
): Promise<string[]> {
  const assets = join(client, 'assets')
  const files: Files = Object.fromEntries(
    readdirSync(assets)
      .filter((name) => ASSET_NAME.test(name))
      .map((name) => [name, sha256(readFileSync(join(assets, name)))]),
  )
  const previous: Files = {}

  try {
    const live = parse((await download(`${site}/${MANIFEST}`)).toString())
    // The same files as live (a re-run, or a change to the Worker only): keep what live kept.
    const wanted = names(live.files) === names(files) ? live.previous : live.files
    await Promise.all(
      Object.entries(wanted)
        .filter(([name]) => ASSET_NAME.test(name) && !Object.hasOwn(files, name))
        .map(async ([name, hash]) => {
          try {
            const data = await download(`${site}/assets/${encodeURIComponent(name)}`)
            // E.g. a challenge page sent as 200: it must not be published under this name.
            if (sha256(data) !== hash) throw new Error('its content has changed')
            writeFileSync(join(assets, name), data)
            previous[name] = hash
          } catch (error) {
            warn(`Previous asset ${name} not kept: ${String(error)}`)
          }
        }),
    )
  } catch (error) {
    warn(`No previous assets kept: ${String(error)}`)
  }

  writeFileSync(join(client, MANIFEST), JSON.stringify({ files, previous } satisfies Manifest))
  return Object.keys(previous)
}

// Real paths: through a symlink the two differ, and the script would do nothing.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const site = process.argv[2]
  if (!site) throw new Error('Usage: tsx scripts/keep-previous-assets.ts <live site URL>')
  const client = fileURLToPath(new URL('../build/client', import.meta.url))
  // `::warning::` makes GitHub Actions show the line on the run's summary page.
  const kept = await keepPreviousAssets(site, client, (message) => {
    console.log(`::warning::${message}`)
  })
  console.log(`Kept ${String(kept.length)} /assets files from the previous build.`)
}
