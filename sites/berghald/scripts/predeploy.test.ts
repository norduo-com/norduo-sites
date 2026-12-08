// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

const script = join(import.meta.dirname, 'predeploy.sh')
const sites: string[] = []

/** A site folder with the script in scripts/, as the script finds its files relative to itself. */
function site(files: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'predeploy-'))
  sites.push(dir)
  mkdirSync(join(dir, 'scripts'))
  cpSync(script, join(dir, 'scripts/predeploy.sh'))
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true })
    writeFileSync(join(dir, name), text)
  }
  return dir
}

const run = (dir: string) =>
  spawnSync('sh', [join(dir, 'scripts/predeploy.sh')], { encoding: 'utf8' })

afterEach(() => {
  for (const dir of sites.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('predeploy.sh', () => {
  it('passes a clean checkout with a production build', () => {
    const dir = site({ 'build/server/wrangler.json': '{"vars":{"ENVIRONMENT":"production"}}' })
    expect(run(dir).status).toBe(0)
  })

  it('passes when nothing is built yet', () => {
    expect(run(site()).status).toBe(0)
  })

  it('fails when .dev.vars exists in the site', () => {
    const result = run(site({ '.dev.vars': 'SENTRY_ENVIRONMENT=development\n' }))
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('.dev.vars exists')
  })

  it('fails when the build carries ENVIRONMENT=development, quoted or not', () => {
    for (const line of [
      "ENVIRONMENT='development'",
      'ENVIRONMENT=development',
      'ENVIRONMENT="development"',
    ]) {
      const result = run(site({ 'build/server/.dev.vars': `${line}\n` }))
      expect(result.status).toBe(1)
      expect(result.stdout).toContain('build/server/.dev.vars')
    }
  })

  it('fails when the built Worker config sets development', () => {
    const dir = site({ 'build/server/wrangler.json': '{"vars":{"ENVIRONMENT":"development"}}' })
    expect(run(dir).status).toBe(1)
  })
})
