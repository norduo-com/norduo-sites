import { execFileSync } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

/** The repository `dir` belongs to, the same for every checkout of it; null outside one. */
function repositoryOf(dir: string): string | null {
  try {
    const found = execFileSync(
      'git',
      ['-C', dir, 'rev-parse', '--path-format=absolute', '--git-common-dir'],
      // A git hook's variables would answer for its repository instead of `dir`'s.
      {
        env: { ...process.env, GIT_DIR: undefined, GIT_WORK_TREE: undefined },
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    )
    return realpathSync.native(found.toString().trim())
  } catch {
    return null
  }
}

/**
 * Where the renderings go: the folder named on the command line, read from where the command
 * was typed. Never one in this repository or a worktree of it, so none gets committed.
 */
export function outputDir(named: string | undefined, typedIn: string): string {
  if (!named) {
    throw new Error('usage: pnpm --filter @norduo/billing render <folder outside the repository>')
  }
  const out = resolve(typedIn, named)
  let existing = out
  while (!existsSync(existing)) existing = dirname(existing)
  if (repositoryOf(existing) === repositoryOf(import.meta.dirname)) {
    throw new Error(`${out} is in this repository; give a folder outside it`)
  }
  return out
}
