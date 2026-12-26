// @vitest-environment node
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

const script = join(import.meta.dirname, 'sourcemaps.sh')
const dirs: string[] = []

/**
 * Stands in for the `sentry` CLI: logs every call as "<SENTRY_PROJECT> <args>". Uploads fail the
 * first FAKE_FAIL_FIRST times for each project, and always for the projects in FAKE_FAIL_PROJECTS.
 * FAKE_FAIL_INJECT makes `sourcemap inject` fail.
 */
const fakeSentry = `#!/bin/sh
echo "\${SENTRY_PROJECT:-} $*" >> "$FAKE_LOG"
if [ "$1 $2" = "sourcemap inject" ]; then
  [ -z "\${FAKE_FAIL_INJECT:-}" ]
  exit
fi
tries="$FAKE_LOG.$SENTRY_PROJECT"
echo x >> "$tries"
case " \${FAKE_FAIL_PROJECTS:-} " in *" $SENTRY_PROJECT "*) exit 1 ;; esac
[ "$(wc -l < "$tries")" -gt "\${FAKE_FAIL_FIRST:-0}" ]
`

/** Doesn't wait; logs how long the script asked for. */
const fakeSleep = `#!/bin/sh
echo "$1" >> "$FAKE_LOG.sleep"
`

/** A site folder with the script in scripts/ and a build with a map in each of the build's folders. */
function site() {
  const dir = mkdtempSync(join(tmpdir(), 'sourcemaps-'))
  dirs.push(dir)
  mkdirSync(join(dir, 'scripts'))
  cpSync(script, join(dir, 'scripts/sourcemaps.sh'))
  for (const file of [
    'build/client/entry.js',
    'build/client/entry.js.map',
    'build/client/assets/chunk.js',
    'build/client/assets/chunk.js.map',
    'build/server/index.js',
    'build/server/index.js.map',
  ]) {
    mkdirSync(join(dir, file, '..'), { recursive: true })
    writeFileSync(join(dir, file), '')
  }
  mkdirSync(join(dir, 'bin'))
  for (const [name, text] of Object.entries({ sentry: fakeSentry, sleep: fakeSleep })) {
    writeFileSync(join(dir, 'bin', name), text)
    chmodSync(join(dir, 'bin', name), 0o755)
  }
  return dir
}

function run(dir: string, env: Record<string, string> = {}) {
  const { SENTRY_AUTH_TOKEN: _token, ...inherited } = process.env
  const result = spawnSync('bash', [join(dir, 'scripts/sourcemaps.sh')], {
    encoding: 'utf8',
    env: {
      ...inherited,
      PATH: `${join(dir, 'bin')}:${process.env.PATH ?? ''}`,
      FAKE_LOG: join(dir, 'sentry.log'),
      SENTRY_AUTH_TOKEN: 'token',
      SOURCEMAPS_RETRY_DELAY: '0',
      ...env,
    },
  })
  const log = existsSync(join(dir, 'sentry.log'))
    ? readFileSync(join(dir, 'sentry.log'), 'utf8').trim().split('\n')
    : []
  const uploads = (project: string) =>
    log.filter((line) => line.startsWith(`${project} sourcemap upload`)).length
  const sleeps = existsSync(join(dir, 'sentry.log.sleep'))
    ? readFileSync(join(dir, 'sentry.log.sleep'), 'utf8').trim().split('\n').map(Number)
    : []
  return { ...result, log, uploads, sleeps }
}

const has = (dir: string, file: string) => existsSync(join(dir, file))

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

// Each case starts a shell and its tools, which can take seconds on a busy machine.
describe('sourcemaps.sh', { timeout: 30_000 }, () => {
  it('uploads both projects once and deletes only the client maps', () => {
    const dir = site()
    const result = run(dir)
    expect(result.status).toBe(0)
    expect(result.uploads('berghald-vefstjorn')).toBe(1)
    expect(result.uploads('berghald-server')).toBe(1)
    expect(result.stdout).not.toContain('::warning::')
    expect(has(dir, 'build/client/entry.js.map')).toBe(false)
    expect(has(dir, 'build/client/assets/chunk.js.map')).toBe(false)
    expect(has(dir, 'build/server/index.js.map')).toBe(true)
  })

  it('retries a failed upload and succeeds without a warning', () => {
    const dir = site()
    const result = run(dir, { FAKE_FAIL_FIRST: '2' })
    expect(result.status).toBe(0)
    expect(result.uploads('berghald-vefstjorn')).toBe(3)
    expect(result.uploads('berghald-server')).toBe(3)
    expect(result.stdout).toContain('failed (try 1 of 4)')
    expect(result.stdout).not.toContain('::warning::')
    expect(has(dir, 'build/client/entry.js.map')).toBe(false)
  })

  it('warns and goes on when every try fails, with no client map left to deploy', () => {
    const dir = site()
    const result = run(dir, { FAKE_FAIL_PROJECTS: 'berghald-vefstjorn berghald-server' })
    expect(result.status).toBe(0)
    expect(result.uploads('berghald-vefstjorn')).toBe(4)
    expect(result.uploads('berghald-server')).toBe(4)
    expect(result.stdout).toContain('::warning::Source maps for berghald-vefstjorn not uploaded')
    expect(result.stdout).toContain('::warning::Source maps for berghald-server not uploaded')
    expect(has(dir, 'build/client/entry.js.map')).toBe(false)
    expect(has(dir, 'build/client/assets/chunk.js.map')).toBe(false)
  })

  it('still uploads the second project when the first one fails', () => {
    const dir = site()
    const result = run(dir, { FAKE_FAIL_PROJECTS: 'berghald-vefstjorn' })
    expect(result.status).toBe(0)
    expect(result.uploads('berghald-server')).toBe(1)
    expect(result.stdout).toContain('::warning::Source maps for berghald-vefstjorn')
    expect(result.stdout).not.toContain('::warning::Source maps for berghald-server')
  })

  it('waits longer before each next try', () => {
    const dir = site()
    const result = run(dir, { FAKE_FAIL_PROJECTS: 'berghald-server', SOURCEMAPS_RETRY_DELAY: '5' })
    expect(result.sleeps).toEqual([5, 10, 15])
    expect(result.stdout).toContain('retrying in 10s')
  })

  it('takes the number of tries from SOURCEMAPS_ATTEMPTS', () => {
    const dir = site()
    const result = run(dir, { FAKE_FAIL_PROJECTS: 'berghald-server', SOURCEMAPS_ATTEMPTS: '2' })
    expect(result.status).toBe(0)
    expect(result.uploads('berghald-server')).toBe(2)
  })

  it('stops, and still deletes the client maps, when inject fails', () => {
    const dir = site()
    const result = run(dir, { FAKE_FAIL_INJECT: '1' })
    expect(result.status).not.toBe(0)
    expect(result.uploads('berghald-vefstjorn')).toBe(0)
    expect(has(dir, 'build/client/entry.js.map')).toBe(false)
    expect(has(dir, 'build/client/assets/chunk.js.map')).toBe(false)
  })

  it('skips Sentry without a token and still deletes the client maps', () => {
    const dir = site()
    const result = run(dir, { SENTRY_AUTH_TOKEN: '' })
    expect(result.status).toBe(0)
    expect(result.log).toEqual([])
    expect(result.stdout).toContain('SENTRY_AUTH_TOKEN is not set')
    expect(has(dir, 'build/client/entry.js.map')).toBe(false)
  })
})
