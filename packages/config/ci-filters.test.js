// `turbo run --affected` picks packages by their own files, not by a task's `inputs`. So a task
// that reads files outside its package must also be run by name in CI, and forgetting one is
// silent: the job is green without having run it.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

const repo = join(import.meta.dirname, '../..')
const read = (file) => readFileSync(join(repo, file), 'utf8')

const { tasks } = JSON.parse(read('turbo.json').replace(/^\s*\/\/.*$/gm, ''))
const readsOutside = Object.entries(tasks)
  .filter(([, task]) => task.inputs?.some((input) => input.startsWith('$TURBO_ROOT$')))
  .map(([name]) => name)

/** Every `package#task` a `turbo run … --filter=package` line in the workflow runs. */
const runByName = read('.github/workflows/ci.yml')
  .split('\n')
  .filter((line) => !line.trim().startsWith('#'))
  .flatMap((line) => {
    const [, command] = line.match(/turbo run (.*)/) ?? []
    if (!command) return []
    const words = command.split(/\s+/)
    const filters = words.flatMap((word) => word.match(/^--filter=(.+)$/)?.[1] ?? [])
    const run = words.filter((word) => /^[\w:]+$/.test(word))
    return filters.flatMap((name) => run.map((task) => `${name}#${task}`))
  })

describe('tasks that read files outside their package', () => {
  it('are found', () => {
    expect(readsOutside).toContain('@norduo/config#test')
  })

  // A task for every package could not be run by name this way.
  it('each name their package in turbo.json', () => {
    expect(readsOutside.filter((name) => !name.includes('#'))).toEqual([])
  })

  it.each(readsOutside)('CI runs %s by name', (name) => {
    expect(runByName).toContain(name)
  })

  it('are run also after a failed step, which would otherwise hide theirs', () => {
    const steps = read('.github/workflows/ci.yml')
      .split(/^ {6}- /m)
      .filter((step) => /turbo run .*--filter=@norduo\//.test(step))
    expect(steps).toHaveLength(2)
    for (const step of steps) expect(step).toContain('!cancelled()')
  })
})
