import { appendFileSync } from 'node:fs'

import type { Reporter, Suite, TestCase } from '@playwright/test/reporter'

/** Markdown for CI's job summary: the tests of one run that passed only on a retry. */
export function retrySummary(run: string, tests: Pick<TestCase, 'outcome' | 'titlePath'>[]) {
  const flaky = tests.filter((t) => t.outcome() === 'flaky')
  // Written when there are none too, so a green run shows the report is there.
  if (!flaky.length) return `**Playwright, ${run}:** no test passed only on a retry.\n\n`
  // The path starts with the unnamed root. In code, so a title's `<head>` isn't read as HTML.
  const lines = flaky.map((t) => `- \`${t.titlePath().filter(Boolean).join(' › ')}\``)
  return `**Playwright, ${run}:** passed only on a retry:\n\n${lines.join('\n')}\n\n`
}

/** A Playwright reporter that adds `retrySummary` to the GitHub job summary. */
export default class RetryReport implements Reporter {
  private suite: Suite | undefined

  constructor(private readonly options: { run: string }) {}

  printsToStdio() {
    return false
  }

  onBegin(_config: unknown, suite: Suite) {
    this.suite = suite
  }

  onEnd() {
    const file = process.env.GITHUB_STEP_SUMMARY
    if (!file) return
    const summary = retrySummary(this.options.run, this.suite?.allTests() ?? [])
    appendFileSync(file, summary)
    // In the log too: a job summary can only be read in the browser.
    console.log(summary.trimEnd())
  }
}
