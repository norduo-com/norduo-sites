// `pnpm check`'s scripts: exclusive.sh (lock and keep-awake) and check.sh (what runs).
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, delimiter, join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const exclusive = join(import.meta.dirname, 'exclusive.sh')
const check = join(import.meta.dirname, 'check.sh')
const repo = join(import.meta.dirname, '../..')

const onPath = (name) =>
  (process.env.PATH ?? '').split(delimiter).find((dir) => existsSync(join(dir, name)))
// Only macOS has it; CI's Linux takes the plain path.
const hasLockf = onPath('lockf') !== undefined

let root
let lock
let env

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'check-scripts-'))
  lock = join(root, 'lock')
  // A lock of the test's own: the real one is held by the `pnpm check` running these tests.
  env = { ...process.env, NORDUO_CHECK_LOCK: lock }
  delete env.NORDUO_CHECK_HOLDS
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

/** A directory holding these executables, each a shell script. */
function stubs(scripts) {
  const bin = join(root, 'bin')
  mkdirSync(bin, { recursive: true })
  for (const [name, body] of Object.entries(scripts)) {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`)
    chmodSync(join(bin, name), 0o755)
  }
  return bin
}

/** Starts a command in its own process group, so a deadlocked one is killed with its children. */
function start(command, args, options = {}) {
  const child = spawn(command, args, { env, detached: true, ...options })
  const output = { stdout: '', stderr: '' }
  child.stdout.on('data', (data) => (output.stdout += data))
  child.stderr.on('data', (data) => (output.stderr += data))
  const done = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      process.kill(-child.pid, 'SIGKILL')
      reject(new Error(`still running after 30 s: ${output.stderr}`))
    }, 30_000)
    child.on('close', (status) => {
      clearTimeout(timer)
      resolve({ status, ...output })
    })
  })
  return { output, done }
}

const run = (command, args, options) => start(command, args, options).done

describe('exclusive.sh', { timeout: 60_000 }, () => {
  it('runs the command and returns its arguments and exit status', async () => {
    const result = await run('sh', [exclusive, 'sh', '-c', 'echo "$1|$2"; exit 3', '-', 'a b', 'c'])
    expect(result).toMatchObject({ status: 3, stdout: 'a b|c\n' })
  })

  it('runs the command without a lock where there is no lockf', async () => {
    const bin = stubs({})
    for (const tool of ['sh', 'dirname']) symlinkSync(join(onPath(tool), tool), join(bin, tool))
    env.PATH = bin
    const result = await run(join(bin, 'sh'), [exclusive, 'sh', '-c', 'echo ran'])
    expect(result).toMatchObject({ status: 0, stdout: 'ran\n', stderr: '' })
    expect(existsSync(lock)).toBe(false)
  })

  // Sessions run `lockf -k /tmp/norduo-check.lock pnpm check`, and a check may run a command
  // that locks that file. Holding it here would deadlock both.
  it('locks its own file, not the one locked by hand', async () => {
    delete env.NORDUO_CHECK_LOCK
    const log = join(root, 'locked')
    const bin = stubs({ lockf: `echo "$*" >> "${log}"` })
    env.PATH = `${bin}${delimiter}${env.PATH}`
    await run('sh', [exclusive, 'true'])
    expect(readFileSync(log, 'utf8')).toContain('/tmp/norduo-pnpm-check.lock')
    expect(readFileSync(log, 'utf8')).not.toContain('/tmp/norduo-check.lock')
  })

  describe.skipIf(!hasLockf)('with lockf', () => {
    it('runs one at a time and says why it waits', async () => {
      const log = join(root, 'log')
      const go = join(root, 'go')
      const first = start('sh', [
        exclusive,
        'sh',
        '-c',
        `echo first-in >> "${log}"; while [ ! -e "${go}" ]; do sleep 0.1; done; echo first-out >> "${log}"`,
      ])
      await vi.waitFor(() => expect(readFileSync(log, 'utf8')).toBe('first-in\n'), 20_000)
      const second = start('sh', [exclusive, 'sh', '-c', `echo second >> "${log}"`])
      await vi.waitFor(() => expect(second.output.stderr).toContain('Waiting for another'), 20_000)
      // Who it waits for: the holder's worktree folder and start time.
      expect(second.output.stderr).toContain(`(${basename(repo)}, since `)
      expect(second.output.stderr).toMatch(/since \d\d \S+ \d\d:\d\d\)/)
      writeFileSync(go, '')
      expect((await first.done).status).toBe(0)
      expect((await second.done).status).toBe(0)
      expect(readFileSync(log, 'utf8')).toBe('first-in\nfirst-out\nsecond\n')
    })

    const endedProcess = () => spawnSync('true', { timeout: 10_000 }).pid

    it.each([
      ['missing', () => undefined],
      ['empty', () => ''],
      ['left by a run that ended', () => `${String(endedProcess())}\nold, since 01 Jan 00:00\n`],
    ])('names no holder when the holder file is %s', async (_, left) => {
      const held = join(root, 'held')
      const go = join(root, 'go')
      const first = start('lockf', [
        '-k',
        lock,
        'sh',
        '-c',
        `touch "${held}"; while [ ! -e "${go}" ]; do sleep 0.1; done`,
      ])
      await vi.waitFor(() => expect(existsSync(held)).toBe(true), 20_000)
      const text = left()
      if (text !== undefined) writeFileSync(`${lock}.holder`, text)
      const second = start('sh', [exclusive, 'true'])
      await vi.waitFor(() => expect(second.output.stderr).toContain('to finish'), 20_000)
      writeFileSync(go, '')
      expect((await first.done).status).toBe(0)
      expect(await second.done).toMatchObject({
        status: 0,
        stderr: 'Waiting for another check on this machine to finish...\n',
      })
    })

    it('does not wait for itself when nested', async () => {
      const result = await run('sh', [exclusive, 'sh', exclusive, 'sh', '-c', 'echo ran'])
      expect(result).toMatchObject({ status: 0, stdout: 'ran\n', stderr: '' })
    })

    it('runs under a lock taken by hand, and lets the command take one', async () => {
      const byHand = join(root, 'by-hand')
      const inside = join(root, 'inside')
      const outer = await run('lockf', ['-k', byHand, 'sh', exclusive, 'echo', 'ran'])
      expect(outer).toMatchObject({ status: 0, stdout: 'ran\n' })
      const inner = await run('sh', [exclusive, 'lockf', '-k', inside, 'echo', 'ran'])
      expect(inner).toMatchObject({ status: 0, stdout: 'ran\n' })
    })

    // Turbo gives tasks only the variables it is told to, so the nested case needs turbo.json.
    it('does not wait for itself in a turbo task', async () => {
      const { globalPassThroughEnv } = JSON.parse(
        readFileSync(join(repo, 'turbo.json'), 'utf8').replace(/^\s*\/\/.*$/gm, ''),
      )
      const workspace = join(root, 'workspace')
      const write = (name, json) => {
        mkdirSync(join(workspace, name, '..'), { recursive: true })
        writeFileSync(join(workspace, name), JSON.stringify(json))
      }
      const { packageManager } = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'))
      write('package.json', { name: 'root', private: true, packageManager })
      writeFileSync(join(workspace, 'pnpm-workspace.yaml'), 'packages:\n  - nested\n')
      write('turbo.json', {
        globalPassThroughEnv: [...globalPassThroughEnv, 'NORDUO_CHECK_LOCK'],
        tasks: { nested: { cache: false } },
      })
      write('nested/package.json', {
        name: 'nested',
        scripts: { nested: `sh '${exclusive}' echo ran-inside` },
      })
      execFileSync('git', ['init', '-q'], { cwd: workspace, timeout: 10_000 })
      const turbo = join(repo, 'node_modules/.bin/turbo')
      const result = await run('sh', [exclusive, turbo, 'run', 'nested'], { cwd: workspace })
      expect(result.stdout).toContain('ran-inside')
      expect(result.status).toBe(0)
    })
  })
})

describe('check.sh', () => {
  // What `sysctl -n kern.sleeptime` prints on macOS. Zero is a Mac that never slept.
  const sleptAt = (sec) => `echo '{ sec = ${String(sec)}, usec = 854683 } Mon Dec 28 2026'`
  let sysctl

  beforeEach(() => (sysctl = sleptAt(0)))

  async function checked(turboStatus, prettierStatus, ...args) {
    const log = join(root, 'log')
    const bin = stubs({
      turbo: `echo "turbo $*" >> "${log}"; exit ${String(turboStatus)}`,
      prettier: `echo "prettier $*" >> "${log}"; exit ${String(prettierStatus)}`,
      sysctl,
    })
    env.PATH = `${bin}${delimiter}${env.PATH}`
    const { status, stderr } = await run('sh', [check, ...args])
    return { status, stderr, log: readFileSync(log, 'utf8').trim().split('\n') }
  }

  it('runs the tasks and the Prettier check, passing arguments to turbo', async () => {
    const { status, log } = await checked(0, 0, '--filter', 'berghald')
    expect(status).toBe(0)
    expect(log).toEqual([
      'turbo run lint typecheck test --continue --output-logs=errors-only --filter berghald',
      'prettier --check .',
    ])
  })

  it.each([
    ['tasks', 1, 0],
    ['Prettier', 0, 1],
  ])('runs both and fails when the %s fail', async (_, turbo, prettier) => {
    const { status, log } = await checked(turbo, prettier)
    expect(status).toBe(1)
    expect(log).toHaveLength(2)
  })

  // A time far ahead stands for a sleep after the run started.
  const during = 9_999_999_999

  it('says a failed run slept, and to rerun it', async () => {
    sysctl = sleptAt(during)
    const { status, stderr } = await checked(1, 0)
    expect(status).toBe(1)
    expect(stderr).toContain('slept during this run')
    expect(stderr).toContain('Rerun')
  })

  it.each([
    ['the Mac last slept before it', 1, sleptAt(1)],
    ['there is no sleep time, as on Linux', 1, 'exit 1'],
    ['the run passed', 0, sleptAt(during)],
  ])('says nothing about sleep when %s', async (_, turbo, stub) => {
    sysctl = stub
    const { stderr } = await checked(turbo, 0)
    expect(stderr).toBe('')
  })
})
