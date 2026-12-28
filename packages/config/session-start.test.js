// .claude/hooks/session-start.sh and .dev.vars: a worktree gets the example's copy, the main
// checkout doesn't. The file turns the Access check off, so where it appears matters.
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const root = join(import.meta.dirname, '../..')
const hook = '.claude/hooks/session-start.sh'
const vars = 'sites/berghald/.dev.vars'

let temp
let main
let worktree
let env

// A spawn blocks the event loop, so only its own timeout can end a hung one.
const timeout = 10_000

const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, stdio: 'pipe', timeout })

/** Runs the hook in a checkout, as Claude Code does, and returns what it prints. */
const start = (cwd) =>
  execFileSync('sh', [hook], {
    cwd,
    env: { ...env, CLAUDE_PROJECT_DIR: cwd },
    encoding: 'utf8',
    timeout,
  })

beforeEach(() => {
  temp = mkdtempSync(join(tmpdir(), 'session-start-'))
  main = join(temp, 'main')
  worktree = join(temp, 'worktree')
  const bin = join(temp, 'bin')
  mkdirSync(bin)
  writeFileSync(join(bin, 'pnpm'), '#!/bin/sh\n')
  chmodSync(join(bin, 'pnpm'), 0o755)

  const inherited = Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
  env = {
    ...Object.fromEntries(inherited),
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    GIT_CONFIG_GLOBAL: join(temp, 'gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  }

  for (const file of [hook, 'sites/berghald/scripts/check-dev-vars.sh']) {
    mkdirSync(join(main, dirname(file)), { recursive: true })
    copyFileSync(join(root, file), join(main, file))
  }
  writeFileSync(join(main, `${vars}.example`), 'ENVIRONMENT=development\n')
  git(main, 'init', '-q', '-b', 'main')
  git(main, 'add', '.')
  git(main, 'commit', '-q', '-m', 'start')
  git(main, 'worktree', 'add', '-q', worktree)
})

afterEach(() => rmSync(temp, { recursive: true, force: true }))

it('copies the example into a worktree without .dev.vars', () => {
  expect(start(worktree)).toContain('Copied')
  expect(readFileSync(join(worktree, vars), 'utf8')).toBe('ENVIRONMENT=development\n')
})

it("leaves a worktree's own .dev.vars alone", () => {
  writeFileSync(join(worktree, vars), 'ENVIRONMENT=mine\n')
  start(worktree)
  expect(readFileSync(join(worktree, vars), 'utf8')).toBe('ENVIRONMENT=mine\n')
})

it('creates none in the main checkout, and says it is missing', () => {
  expect(start(main)).toContain('.dev.vars is missing')
  expect(existsSync(join(main, vars))).toBe(false)
})

describe('behind origin/main', () => {
  beforeEach(() => {
    const origin = join(temp, 'origin.git')
    git(temp, 'clone', '-q', '--bare', main, origin)
    git(main, 'remote', 'add', 'origin', origin)
    git(main, 'commit', '-q', '--allow-empty', '-m', 'ahead')
    git(main, 'push', '-q', 'origin', 'main')
  })

  it('says rebase when the branch has no upstream', () => {
    expect(start(worktree)).toContain('git rebase origin/main')
  })

  it('says rebase when the upstream is main, as on a new session branch', () => {
    git(worktree, 'branch', '--set-upstream-to=origin/main')
    expect(start(worktree)).toContain('git rebase origin/main')
  })

  it('says merge once the branch is pushed', () => {
    git(worktree, 'push', '-q', '-u', 'origin', 'HEAD')
    expect(start(worktree)).toContain('git merge origin/main')
  })

  const commit = (message) => git(worktree, 'commit', '-q', '--allow-empty', '-m', message)
  /** Commits, and pushes that as another branch for this one to be stacked on. */
  const pushBase = () => {
    commit('base')
    git(worktree, 'push', '-q', 'origin', 'HEAD:base')
  }

  it('names the branch a stacked branch is built on', () => {
    pushBase()
    commit('mine')
    expect(start(worktree)).toContain('unmerged commits also on origin/base.')
  })

  it('names it before the stacked branch has commits of its own', () => {
    pushBase()
    expect(start(worktree)).toContain('unmerged commits also on origin/base.')
  })

  it('names it after the base has moved on', () => {
    pushBase()
    commit('more on the base')
    git(worktree, 'push', '-q', 'origin', 'HEAD:base')
    git(worktree, 'reset', '-q', '--hard', 'HEAD~1')
    commit('mine')
    expect(start(worktree)).toContain('unmerged commits also on origin/base.')
  })

  it("does not take a pushed branch's own remote copy for a base", () => {
    commit('mine')
    git(worktree, 'push', '-q', '-u', 'origin', 'HEAD')
    const output = start(worktree)
    expect(output).toContain('git merge origin/main before building')
    expect(output).not.toContain('unmerged')
  })
})
