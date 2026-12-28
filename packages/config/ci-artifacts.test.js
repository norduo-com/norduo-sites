// What a failed end-to-end run in CI keeps. The repo is public, so anyone can download it.
import { existsSync, globSync, readFileSync } from 'node:fs'
import { dirname, join, matchesGlob } from 'node:path'

import { describe, expect, it } from 'vitest'

const repo = join(import.meta.dirname, '../..')
const read = (file) => readFileSync(join(repo, file), 'utf8')

const ci = read('.github/workflows/ci.yml')
const e2e = ci.slice(ci.indexOf('\n  e2e:'), ci.indexOf('\n  preview:'))
const upload = e2e.slice(e2e.indexOf('actions/upload-artifact'))
const paths = upload
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line.includes('/test-results'))

// The configs CI runs: a package's `test:e2e`, not the screenshots one.
const configs = globSync('{apps,packages,sites}/*/playwright*.config.ts', { cwd: repo }).filter(
  (file) => !file.includes('screenshots') && existsSync(join(repo, dirname(file), 'package.json')),
)

describe('the files a failed end-to-end run uploads', () => {
  it('are screenshots only: traces and error text hold test tokens', () => {
    expect(paths.length).toBeGreaterThan(0)
    for (const path of paths) expect(path).toMatch(/\/test-results\/\*\*\/\*\.png$/)
    expect(upload).not.toMatch(/playwright-report|trace|\.wrangler|\.dev\.vars/)
  })

  it('come from a job with no secrets', () => {
    expect(e2e).not.toContain('secrets.')
  })

  it.each(configs)('include the screenshots %s takes', (config) => {
    const shot = join(dirname(config), 'test-results/a-test/test-failed-1.png')
    expect(paths.some((path) => matchesGlob(shot, path))).toBe(true)
    expect(read(config)).toContain("screenshot: 'only-on-failure'")
  })
})
