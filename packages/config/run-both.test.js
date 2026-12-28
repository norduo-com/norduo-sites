// Runs both of Berghald's end-to-end suites, whatever the first one does (run-both.sh).
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

const script = join(import.meta.dirname, 'run-both.sh')

const run = (...args) => spawnSync('sh', [script, ...args], { encoding: 'utf8', timeout: 10_000 })

describe('run-both.sh', () => {
  it.each([
    ['both pass', 'echo one', 'echo two', 0],
    ['the first fails', 'echo one; exit 3', 'echo two', 3],
    ['the second fails', 'echo one', 'echo two; exit 4', 4],
    ['both fail', 'echo one; exit 3', 'echo two; exit 4', 4],
  ])('runs both when %s', (_, first, second, status) => {
    expect(run(first, second)).toMatchObject({ status, stdout: 'one\ntwo\n' })
  })

  it('gives each command the arguments after them', () => {
    expect(run('echo "$#"', 'echo "$1|$2"', 'a b', 'c').stdout).toBe('2\na b|c\n')
  })

  it('does not start the second after Ctrl-C', { timeout: 30_000 }, async () => {
    const root = mkdtempSync(join(tmpdir(), 'run-both-'))
    try {
      const ready = join(root, 'ready')
      // As Playwright does: it handles the signal itself and exits with a status.
      const first = `trap 'exit 130' INT; touch "${ready}"; sleep 20`
      const child = spawn('sh', [script, first, 'echo second'], { detached: true })
      let stdout = ''
      child.stdout.on('data', (data) => (stdout += data))
      const closed = new Promise((resolve) => child.on('close', resolve))
      await vi.waitFor(() => expect(existsSync(ready)).toBe(true), 10_000)
      // The whole process group, as a terminal does.
      process.kill(-child.pid, 'SIGINT')
      expect(await closed).toBe(130)
      expect(stdout).toBe('')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
