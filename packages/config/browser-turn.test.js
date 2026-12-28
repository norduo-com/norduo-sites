// Browser runs take turns (browser-turn.sh), and every Playwright script goes through it.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const turn = join(import.meta.dirname, 'browser-turn.sh')
const exclusive = join(import.meta.dirname, 'exclusive.sh')
const repo = join(import.meta.dirname, '../..')

// Only macOS has it; CI's Linux has no lock to test.
const hasLockf = (process.env.PATH ?? '')
  .split(delimiter)
  .some((dir) => existsSync(join(dir, 'lockf')))

describe('scripts that run Playwright', () => {
  const manifests = ['.', 'apps', 'packages', 'sites'].flatMap((folder) =>
    folder === '.'
      ? ['package.json']
      : readdirSync(join(repo, folder))
          .map((name) => join(folder, name, 'package.json'))
          .filter((file) => existsSync(join(repo, file))),
  )
  const scripts = manifests.flatMap((file) =>
    Object.entries(JSON.parse(readFileSync(join(repo, file), 'utf8')).scripts ?? {})
      .filter(([, script]) => /playwright test|run test:e2e/.test(script))
      .map(([name, script]) => [`${file} ${name}`, script]),
  )

  it('are found', () => expect(scripts.length).toBeGreaterThanOrEqual(6))

  it.each(scripts)('%s takes its turn', (_, script) => {
    // A build before it may run beside others; nothing after it runs the browser.
    const [before, after] = script.split('/browser-turn.sh ')
    expect(after).toMatch(/playwright|test:e2e/)
    expect(before).not.toMatch(/playwright test|run test:e2e/)
  })
})

describe('browser-turn.sh', { timeout: 60_000 }, () => {
  let root
  let lock
  let checkLock
  let env

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'browser-turn-'))
    lock = join(root, 'e2e-lock')
    checkLock = join(root, 'check-lock')
    env = { ...process.env, NORDUO_E2E_LOCK: lock, NORDUO_CHECK_LOCK: checkLock }
    // As on a laptop, also when these tests run in CI.
    delete env.CI
    delete env.E2E_WAIT
    delete env.NORDUO_CHECK_HOLDS
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  function start(script, ...args) {
    const child = spawn('sh', [script, ...args], { env, detached: true })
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

  /** A browser run that keeps the turn until `release` is called. */
  async function holding() {
    const held = join(root, 'held')
    const go = join(root, 'go')
    const run = start(
      turn,
      'sh',
      '-c',
      `touch "${held}"; while [ ! -e "${go}" ]; do sleep 0.1; done`,
    )
    await vi.waitFor(() => expect(existsSync(held)).toBe(true), 20_000)
    const release = async () => {
      writeFileSync(go, '')
      expect((await run.done).status).toBe(0)
    }
    return release
  }

  it('runs the command and returns its arguments and exit status', async () => {
    const result = await start(turn, 'sh', '-c', 'echo "$1|$2"; exit 3', '-', 'a b', 'c').done
    expect(result).toMatchObject({ status: 3, stdout: 'a b|c\n' })
  })

  describe.skipIf(!hasLockf)('with lockf', () => {
    it('runs one browser run at a time and says why it waits', async () => {
      const release = await holding()
      const second = start(turn, 'echo', 'ran')
      await vi.waitFor(
        () => expect(second.output.stderr).toContain('Waiting for another browser run'),
        20_000,
      )
      expect(second.output.stdout).toBe('')
      await release()
      expect(await second.done).toMatchObject({ status: 0, stdout: 'ran\n' })
    })

    it('does not hold up a check', async () => {
      const release = await holding()
      const check = await start(exclusive, 'echo', 'checked').done
      expect(check).toMatchObject({ status: 0, stdout: 'checked\n', stderr: '' })
      await release()
    })

    it.each([
      ['E2E_WAIT', '0'],
      ['CI', 'true'],
    ])('does not wait when %s is %s', async (name, value) => {
      const release = await holding()
      env[name] = value
      const now = await start(turn, 'echo', 'ran').done
      expect(now).toMatchObject({ status: 0, stdout: 'ran\n', stderr: '' })
      await release()
    })

    it('does not wait for itself when nested', async () => {
      const result = await start(turn, 'sh', turn, 'echo', 'ran').done
      expect(result).toMatchObject({ status: 0, stdout: 'ran\n', stderr: '' })
    })
  })
})
