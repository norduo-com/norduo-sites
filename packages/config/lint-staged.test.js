// The pre-commit hook's ESLint command (lint-staged in the root package.json), run on a tracked
// file. An ESLint update once broke its flags while `pnpm check` and CI, which run `eslint .`,
// stayed green.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'

import { expect, it } from 'vitest'

const repo = join(import.meta.dirname, '../..')
// Type-checked TypeScript in a package with its own eslint.config.js, as most commits hold.
const file = 'packages/cms/src/server/run-mode.ts'

const commands = Object.values(
  JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'))['lint-staged'],
).flat()

it('lints a tracked file with the command from package.json', { timeout: 60_000 }, () => {
  const command = commands.find((c) => c.startsWith('eslint '))
  expect(command).toBeDefined()
  // Every flag as the hook passes it, except that a test must not rewrite files.
  const [, ...args] = command.split(/\s+/).map((a) => (a === '--fix' ? '--fix-dry-run' : a))
  // lint-staged runs the root's ESLint.
  const path = `${join(repo, 'node_modules/.bin')}${delimiter}${process.env.PATH}`
  const result = spawnSync('eslint', [...args, join(repo, file)], {
    cwd: repo,
    encoding: 'utf8',
    env: { ...process.env, PATH: path },
    // Under the test's own: a spawn blocks the event loop, so only this can end a hung ESLint.
    timeout: 50_000,
  })
  expect(result.status, `${result.error ?? ''}${result.stdout}${result.stderr}`).toBe(0)
})
