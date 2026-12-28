// The pre-commit hook's lint-staged run. Its ESLint command (in the root package.json) is run on a
// tracked file: an ESLint update once broke the flags while `pnpm check` and CI, which run
// `eslint .`, stayed green.
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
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

// The hook keeps lint-staged's progress quiet, which must not hide why a commit was refused.
it("prints a failing command's errors with the hook's flags", { timeout: 60_000 }, () => {
  const hook = readFileSync(join(repo, '.husky/pre-commit'), 'utf8')
  const [, flags] = hook.match(/lint-staged(.*)/)
  const temp = mkdtempSync(join(tmpdir(), 'lint-staged-'))
  // Not the real repository's, when the tests run from a git hook.
  const inherited = Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
  const env = {
    ...Object.fromEntries(inherited),
    GIT_CONFIG_GLOBAL: join(temp, 'gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  }
  const git = (...args) => execFileSync('git', args, { cwd: temp, env, timeout: 10_000 })
  const write = (name, text) => writeFileSync(join(temp, name), text)
  try {
    write('package.json', JSON.stringify({ 'lint-staged': { '*.txt': 'node fail.js' } }))
    write('fail.js', "console.error('the reason it failed')\nprocess.exit(1)\n")
    git('init', '-q')
    git('add', '.')
    git('commit', '-q', '-m', 'start')
    write('a.txt', 'a\n')
    git('add', 'a.txt')

    const lintStaged = join(repo, 'node_modules/.bin/lint-staged')
    const result = spawnSync(lintStaged, flags.split(/\s+/).filter(Boolean), {
      cwd: temp,
      env,
      encoding: 'utf8',
      timeout: 50_000,
    })
    const output = `${result.error ?? ''}${result.stdout}${result.stderr}`
    expect(result.status, output).toBe(1)
    expect(output).toContain('the reason it failed')
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
})
