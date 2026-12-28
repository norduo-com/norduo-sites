// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { Suite } from '@playwright/test/reporter'
import { afterEach, describe, expect, it, vi } from 'vitest'

import RetryReport, { retrySummary } from './retry-report'

const test = (outcome: 'expected' | 'flaky' | 'unexpected', title: string) => ({
  outcome: () => outcome,
  titlePath: () => ['', 'mobile', 'menu.spec.ts', title],
})

describe('retrySummary', () => {
  it('lists only the tests that passed on a retry', () => {
    const summary = retrySummary('main', [
      test('expected', 'opens'),
      test('flaky', 'closes the <head>'),
      test('unexpected', 'fails'),
    ])
    expect(summary).toBe(
      '**Playwright, main:** passed only on a retry:\n\n' +
        '- `mobile › menu.spec.ts › closes the <head>`\n\n',
    )
  })

  it('says so when there are none', () => {
    expect(retrySummary('main', [test('expected', 'opens')])).toBe(
      '**Playwright, main:** no test passed only on a retry.\n\n',
    )
  })
})

describe('RetryReport', () => {
  const dir = mkdtempSync(join(tmpdir(), 'retry-report-'))
  afterEach(() => {
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true, force: true })
  })

  it('adds each run to the job summary file', () => {
    const file = join(dir, 'summary.md')
    vi.stubEnv('GITHUB_STEP_SUMMARY', file)
    for (const run of ['main', 'production']) {
      const report = new RetryReport({ run })
      report.onBegin({}, { allTests: () => [test('flaky', 'opens')] } as unknown as Suite)
      report.onEnd()
    }
    expect(readFileSync(file, 'utf8')).toContain('**Playwright, main:**')
    expect(readFileSync(file, 'utf8')).toContain('**Playwright, production:**')
  })
})
