import { execFileSync, spawnSync } from 'node:child_process'
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const script = join(import.meta.dirname, 'check-private-strings.sh')
const defaultList = 'repos/norduo-content/norduo/private-strings.txt'

let root
let repo
let home
let env

function write(dir, name, text) {
  mkdirSync(dirname(join(dir, name)), { recursive: true })
  writeFileSync(join(dir, name), text)
}

const git = (...args) => execFileSync('git', args, { cwd: repo, env })

function stage(name, text) {
  write(repo, name, text)
  git('add', name)
}

const commit = () => git('commit', '-q', '-m', 'test')

/** Writes the list and returns the variables that point the check at it. */
function listed(list) {
  write(root, 'list.txt', `${list.join('\n')}\n`)
  return { NORDUO_PRIVATE_STRINGS: join(root, 'list.txt') }
}

/** Runs the check as a hook does, with a list of these lines unless `list` is null. */
function check(list = ['Zyxa Invented', '000111-2222'], ...args) {
  const vars = { ...env, ...(list && listed(list)) }
  return spawnSync('sh', [script, ...args], { cwd: repo, env: vars, encoding: 'utf8' })
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'private-strings-'))
  repo = join(root, 'repo')
  home = join(root, 'home')
  mkdirSync(repo)
  mkdirSync(home)
  // No GIT_* from a surrounding hook, no real config and no real list under HOME.
  const inherited = Object.entries(process.env).filter(
    ([key]) => !key.startsWith('GIT_') && key !== 'NORDUO_PRIVATE_STRINGS',
  )
  env = {
    ...Object.fromEntries(inherited),
    HOME: home,
    XDG_CONFIG_HOME: home,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  }
  git('init', '-q')
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('check-private-strings.sh', () => {
  it('does nothing without a list', () => {
    stage('a.txt', 'Zyxa Invented\n')
    expect(check(null).status).toBe(0)

    env.NORDUO_PRIVATE_STRINGS = join(root, 'absent.txt')
    expect(check(null).status).toBe(0)
  })

  it('reads the list under HOME when the variable is unset', () => {
    write(home, defaultList, 'Zyxa Invented\n')
    stage('a.txt', 'Zyxa Invented\n')
    expect(check(null).status).toBe(1)
  })

  it('passes a clean commit, even with blank lines in the list', () => {
    stage('a.txt', 'nothing to see\n')
    expect(check(['', 'Zyxa Invented', '   ', '']).status).toBe(0)
  })

  it('stops an added line, whatever its case, and says where but not what', () => {
    stage('docs/a.txt', 'first\nsecond\n')
    commit()
    stage('docs/a.txt', 'first\nKt. 000111-2222\nsecond\nby ZYXA invented\n')

    const result = check()
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('docs/a.txt:2\ndocs/a.txt:4\n')
    expect(result.stderr).not.toMatch(/zyxa|000111/i)
  })

  it('matches Icelandic capitals under the C locale', () => {
    Object.assign(env, { LANG: 'C', LC_ALL: 'C' })
    stage('a.txt', 'ÞYXA ÖRNSDÓTTIR\n')
    expect(check(['Þyxa Örnsdóttir']).status).toBe(1)
  })

  it('reads a list saved with a byte-order mark', () => {
    stage('a.txt', 'Zyxa Invented\n')
    expect(check(['\uFEFFZyxa Invented']).status).toBe(1)
  })

  it('looks inside binary files', () => {
    stage('a.bin', '\0\u0001 before\0Zyxa Invented\n')
    expect(check().status).toBe(1)
  })

  it('looks at a symlink replaced by a file', () => {
    symlinkSync('elsewhere', join(repo, 'a.txt'))
    git('add', 'a.txt')
    commit()
    rmSync(join(repo, 'a.txt'))
    stage('a.txt', 'Zyxa Invented\n')
    expect(check().status).toBe(1)
  })

  it('searches the added text, not the path of a file that is already there', () => {
    stage('zyxa invented/a.txt', 'one\n')
    commit()
    stage('zyxa invented/a.txt', 'one\ntwo\n')
    expect(check().status).toBe(0)
  })

  it('stops a new file named after a listed string', () => {
    stage('photos/zyxa invented.txt', '')
    const result = check()
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('photos/zyxa invented.txt')
  })

  it('ignores lines the commit keeps or removes', () => {
    stage('a.txt', 'Zyxa Invented\nkept\n')
    stage('b.txt', 'Zyxa Invented\n')
    commit()
    stage('a.txt', 'Zyxa Invented\nkept\nnew line\n')
    stage('b.txt', 'gone\n')

    expect(check().status).toBe(0)
  })

  it('ignores what is not staged', () => {
    stage('a.txt', 'clean\n')
    write(repo, 'a.txt', 'Zyxa Invented\n')
    expect(check().status).toBe(0)
  })
})

describe('check-private-strings.sh <file>', () => {
  it('does nothing without a list', () => {
    write(repo, 'body.md', 'Zyxa Invented\n')
    expect(check(null, 'body.md').status).toBe(0)
  })

  it('passes a clean file', () => {
    write(repo, 'body.md', 'nothing to see\n')
    expect(check(undefined, 'body.md').status).toBe(0)
  })

  it('stops a listed string in any of the files, and says where but not what', () => {
    write(repo, 'title.txt', 'clean\n')
    write(repo, 'body.md', '# Heading\n\nby ZYXA invented\n')

    const result = check(undefined, 'title.txt', 'body.md')
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('body.md:3\n')
    expect(result.stderr).not.toMatch(/zyxa/i)
  })

  it('fails on a file it cannot read', () => {
    expect(check(undefined, 'absent.md').status).toBe(1)
  })
})

describe('.husky/commit-msg', () => {
  const hook = join(import.meta.dirname, '../../.husky/commit-msg')

  // The hook as husky runs it: by `sh`, from the root of a repo that has the script.
  beforeEach(() => {
    mkdirSync(join(repo, 'packages/config'), { recursive: true })
    symlinkSync(script, join(repo, 'packages/config/check-private-strings.sh'))
    write(repo, 'hooks/commit-msg', `#!/bin/sh\n${readFileSync(hook, 'utf8')}`)
    chmodSync(join(repo, 'hooks/commit-msg'), 0o755)
    git('config', 'core.hooksPath', 'hooks')
    Object.assign(env, listed(['Zyxa Invented']))
  })

  /** A real commit, so git sets the hook's arguments and environment. */
  const tryCommit = (...args) =>
    spawnSync('git', ['commit', '-q', '--allow-empty', ...args], {
      cwd: repo,
      env,
      encoding: 'utf8',
    })

  it('does nothing without a list', () => {
    env.NORDUO_PRIVATE_STRINGS = join(root, 'absent.txt')
    expect(tryCommit('-m', 'Zyxa Invented').status).toBe(0)
  })

  it('stops a message with a listed string, and says where but not what', () => {
    const result = tryCommit('-m', 'fix: typo', '-m', 'For zyxa invented')
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('commit message:3\n')
    expect(result.stderr).not.toMatch(/zyxa/i)

    expect(tryCommit('-m', 'fix: typo').status).toBe(0)
  })

  it('checks a "#" line, which git may keep', () => {
    expect(tryCommit('-m', '# Zyxa Invented').status).not.toBe(0)

    env.GIT_EDITOR = 'true'
    expect(tryCommit('--cleanup=whitespace', '-e', '-m', '# Zyxa Invented').status).not.toBe(0)
  })

  it('leaves out the diff of `commit -v`, which holds removed lines', () => {
    env.GIT_EDITOR = 'true'
    stage('a.txt', 'Zyxa Invented\n')
    // Committed with the hook off, so that there is a listed line to remove.
    git('commit', '-q', '--no-verify', '-m', 'add')
    stage('a.txt', 'gone\n')

    expect(tryCommit('-v', '-e', '-m', 'For Zyxa Invented').status).not.toBe(0)
    expect(tryCommit('-v', '-e', '-m', 'fix').status).toBe(0)
  })
})
