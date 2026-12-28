// .claude/hooks is outside every package, so `pnpm check` and CI never lint it: only the
// pre-commit hook does, with the folder's own config, which could break unnoticed.
import { readdirSync } from 'node:fs'
import { join } from 'node:path'

import { ESLint } from 'eslint'
import { expect, it } from 'vitest'

const hooks = join(import.meta.dirname, '../../.claude/hooks')
const files = readdirSync(hooks).filter((name) => /\.m?js$/.test(name))

it("lints the Claude hooks with the folder's own config", { timeout: 60_000 }, async () => {
  expect(files).toContain('check-public-text.mjs')
  const eslint = new ESLint({ cwd: hooks })
  // An empty config would pass the lint below too.
  const config = await eslint.calculateConfigForFile('check-public-text.mjs')
  expect(config?.rules?.['@typescript-eslint/no-unused-vars']?.[0]).toBe(2)
  const results = await eslint.lintFiles(files)
  expect(results).toHaveLength(files.length)
  expect(results.flatMap((result) => result.messages)).toEqual([])
})
