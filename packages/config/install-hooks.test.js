// The git hooks that install packages when pnpm-lock.yaml changes (.husky), in a throwaway
// repo with a `pnpm` that only records which lockfile it installed.
import { execFileSync, spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const husky = join(import.meta.dirname, '../../.husky')

let root
let repo
let env

const write = (name, text) => writeFileSync(join(repo, name), text)
// A spawn blocks the event loop, so only its own timeout can end a hung one.
const timeout = 10_000
const git = (...args) => execFileSync('git', args, { cwd: repo, env, stdio: 'pipe', timeout })

function commit(name, text) {
  write(name, text)
  git('add', name)
  git('commit', '-q', '-m', name)
}

/** The lockfiles installed since the last call, oldest first. */
function installed() {
  const log = join(root, 'installed')
  const lines = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []
  rmSync(log, { force: true })
  return lines
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'install-hooks-'))
  repo = join(root, 'repo')
  const bin = join(root, 'bin')
  const hooks = join(root, 'hooks')
  for (const dir of [repo, bin, hooks]) mkdirSync(dir)

  const script = (path, body) => {
    writeFileSync(path, `#!/bin/sh\n${body}\n`)
    chmodSync(path, 0o755)
  }
  // One line per install: the lockfile's lines joined.
  script(
    join(bin, 'pnpm'),
    `tr '\\n' ' ' < pnpm-lock.yaml | sed 's/ $//' >> "${root}/installed"; echo >> "${root}/installed"`,
  )
  // As husky runs them.
  for (const name of ['post-checkout', 'post-merge', 'post-rewrite']) {
    script(join(hooks, name), `exec sh -e '${join(husky, name)}' "$@"`)
  }

  const inherited = Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
  env = {
    ...Object.fromEntries(inherited),
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    GIT_CONFIG_GLOBAL: join(root, 'gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  }
  git('init', '-q', '-b', 'main')
  commit('pnpm-lock.yaml', 'base\n')
  git('config', 'core.hooksPath', hooks)
  git('switch', '-q', '-c', 'topic')
  installed()
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

/** Commits on main, then goes back to the topic branch. */
function onMain(name, text) {
  git('switch', '-q', 'main')
  commit(name, text)
  git('switch', '-q', 'topic')
  installed()
}

describe('after a rebase', () => {
  it("installs the branch's own lockfile again when main did not change it", () => {
    commit('pnpm-lock.yaml', 'base\ntopic\n')
    commit('a.txt', 'a\n')
    onMain('b.txt', 'b\n')
    git('rebase', '-q', 'main')
    // post-checkout installs main's when the rebase starts, then post-rewrite the branch's.
    expect(installed()).toEqual(['base', 'base topic'])
  })

  it("installs main's new lockfile", () => {
    commit('a.txt', 'a\n')
    onMain('pnpm-lock.yaml', 'base\nmain\n')
    git('rebase', '-q', 'main')
    expect(installed().at(-1)).toBe('base main')
  })

  it('does not install when no lockfile changed', () => {
    commit('a.txt', 'a\n')
    onMain('b.txt', 'b\n')
    git('rebase', '-q', 'main')
    expect(installed()).toEqual([])
  })

  it('does not install after an amended commit', () => {
    commit('a.txt', 'a\n')
    write('pnpm-lock.yaml', 'base\namended\n')
    git('commit', '-q', '--amend', '--no-edit', '-a')
    expect(installed()).toEqual([])
  })
})

describe('post-merge', () => {
  const run = () => spawnSync('sh', ['-e', join(husky, 'post-merge')], { cwd: repo, env, timeout })

  it('succeeds in a checkout without .dev.vars', () => {
    git('update-ref', 'ORIG_HEAD', 'HEAD')
    expect(run().status).toBe(0)
    expect(installed()).toEqual([])
  })
})
