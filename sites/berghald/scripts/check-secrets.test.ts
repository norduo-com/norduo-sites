// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import pkg from '../package.json'

const script = join(import.meta.dirname, 'check-secrets.ts')
const dirs: string[] = []

const NAMES = [
  'ENQUIRY_SECRET',
  'PREVIEW_SECRET',
  'TURNSTILE_SECRET',
  'R2_ACCOUNT_ID',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'SENTRY_DSN',
  'SENTRY_ADMIN_DSN',
]

/**
 * Stands in for wrangler: logs every call and prints the file named after its first two
 * arguments. FAKE_EXIT makes it fail after printing, FAKE_HANG makes it never answer in time.
 */
const fakeWrangler = `#!/bin/sh
echo "$*" >> "$FAKE_DIR/calls.log"
if [ -n "\${FAKE_HANG:-}" ]; then exec sleep 30; fi
cat "$FAKE_DIR/$1-$2.json"
echo "invented account detail" >&2
exit "\${FAKE_EXIT:-0}"
`

const secretList = (names: string[]) =>
  JSON.stringify(names.map((name) => ({ name, type: 'secret_text' })))

const versionView = (names: string[]) =>
  JSON.stringify({
    resources: {
      bindings: [
        { name: 'ACCESS_AUD', type: 'plain_text', text: 'invented-var-value' },
        ...names.map((name) => ({ name, type: 'secret_text' })),
      ],
    },
  })

/** Listed oldest first, as wrangler does. */
const versionList = JSON.stringify([
  { id: 'older-version', number: 9 },
  { id: 'newest-version', number: 10 },
])

function run(
  args: string[],
  files: Record<string, string>,
  env: Record<string, string> = {},
  { installed = true } = {},
) {
  const dir = mkdtempSync(join(tmpdir(), 'check-secrets-'))
  dirs.push(dir)
  if (installed) {
    writeFileSync(join(dir, 'wrangler'), fakeWrangler)
    chmodSync(join(dir, 'wrangler'), 0o755)
  }
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
  const result = spawnSync(process.execPath, ['--import', 'tsx', script, ...args], {
    cwd: join(import.meta.dirname, '..'),
    encoding: 'utf8',
    env: {
      ...process.env,
      // Without the fake, nothing else on PATH may answer as wrangler.
      PATH: installed ? `${dir}:${process.env.PATH ?? ''}` : dir,
      FAKE_DIR: dir,
      ...env,
    },
  })
  const log = join(dir, 'calls.log')
  const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []
  return { ...result, calls }
}

const production = (names: string[]) => ({ 'secret-list.json': secretList(names) })
const preview = (names: string[]) => ({
  'versions-list.json': versionList,
  'versions-view.json': versionView(names),
})

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

// Each `run` starts Node with tsx, which takes seconds on a busy machine, and some tests run
// it four times.
describe('check-secrets.ts', { timeout: 30_000 }, () => {
  it('says the Worker has them all, without a warning', () => {
    const result = run(['production'], production(NAMES))
    expect(result.status).toBe(0)
    expect(result.stdout).toBe('Worker berghald has every required secret.\n')
    expect(result.calls).toEqual(['secret list --name berghald'])
  })

  it('warns about each missing secret of production', () => {
    const present = NAMES.filter((name) => !['ENQUIRY_SECRET', 'SENTRY_DSN'].includes(name))
    const result = run(['production'], production([...present, 'UNRELATED']))
    expect(result.status).toBe(0)
    const warnings = result.stdout.trim().split('\n')
    expect(warnings).toHaveLength(2)
    expect(warnings[0]).toContain('::warning::Worker berghald lacks the secret ENQUIRY_SECRET')
    expect(warnings[1]).toContain('::warning::Worker berghald lacks the secret SENTRY_DSN')
  })

  it('reads the newest preview version and prints no value from it', () => {
    const result = run(['preview'], preview(NAMES.filter((name) => name !== 'PREVIEW_SECRET')))
    expect(result.status).toBe(0)
    expect(result.calls).toEqual([
      'versions list --name berghald-preview --json',
      'versions view newest-version --name berghald-preview --json',
    ])
    expect(result.stdout).toContain('Worker berghald-preview lacks the secret PREVIEW_SECRET')
    expect(result.stdout.trim().split('\n')).toHaveLength(1)
    expect(result.stdout).not.toContain('invented-var-value')
  })

  it('warns and exits 0 when listing fails or is refused, without repeating its output', () => {
    for (const target of ['production', 'preview']) {
      const result = run([target], { ...production(NAMES), ...preview(NAMES) }, { FAKE_EXIT: '1' })
      expect(result.status).toBe(0)
      expect(result.stdout).toContain('not checked: wrangler ')
      expect(result.stdout).toContain(' failed.')
      expect(result.stdout + result.stderr).not.toContain('invented')
    }
  })

  it('warns and exits 0 on output it cannot read', () => {
    for (const [target, files] of [
      ['production', { 'secret-list.json': 'invented-var-value, not JSON' }],
      ['production', { 'secret-list.json': '{"invented":"object"}' }],
      ['preview', { 'versions-list.json': versionList, 'versions-view.json': '{}' }],
      ['preview', { 'versions-list.json': '[]' }],
    ] as const) {
      const result = run([target], files)
      expect(result.status).toBe(0)
      expect(result.stdout).toContain('not checked')
      expect(result.stdout + result.stderr).not.toContain('invented')
    }
  })

  it('gives up on a wrangler that hangs', () => {
    const result = run(['production'], production(NAMES), {
      FAKE_HANG: '1',
      SECRETS_CHECK_TIMEOUT_MS: '200',
    })
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('wrangler secret list timed out')
  })

  it('warns and exits 0 without wrangler or a target', () => {
    const missing = run(['production'], {}, {}, { installed: false })
    expect(missing.status).toBe(0)
    expect(missing.stdout).toContain('could not run')

    const result = run([], {})
    expect(result.status).toBe(0)
    expect(result.stdout).toContain('::warning::Secrets not checked')
    expect(result.calls).toEqual([])
  })

  it('cannot change the outcome of either deploy script, and warns if it crashes', () => {
    const chained = (target: string) =>
      `(tsx scripts/check-secrets.ts ${target} || echo '::warning::Secrets not checked: the check crashed.') && `
    expect(pkg.scripts.deploy).toContain(chained('production'))
    expect(pkg.scripts['deploy:preview']).toContain(chained('preview'))
  })
})
