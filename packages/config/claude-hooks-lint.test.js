// .claude/hooks is outside every package, so `pnpm check` and CI never lint it: only the
// pre-commit hook does, with the folder's own config, which could break unnoticed.
import { join } from 'node:path'

import { ESLint } from 'eslint'
import { expect, it } from 'vitest'

const hooks = join(import.meta.dirname, '../../.claude/hooks')
const file = 'allow-review-post.mjs'

it("lints a Claude hook with the folder's own config", { timeout: 60_000 }, async () => {
  const eslint = new ESLint({ cwd: hooks })
  // An empty config would pass the lint below too.
  const config = await eslint.calculateConfigForFile(file)
  expect(config?.rules?.['@typescript-eslint/no-unused-vars']?.[0]).toBe(2)
  const [result] = await eslint.lintFiles([file, 'eslint.config.js'])
  expect(result.messages).toEqual([])
})
