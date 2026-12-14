import { createHash } from 'node:crypto'

/**
 * The ports the e2e web servers listen on. CI has the machine to itself and keeps 4173 and
 * 4174. Elsewhere they follow from the checkout's path, so runs from different worktrees
 * don't meet. Not a random free port: Playwright loads its config again in every worker,
 * and each load has to give the same answer.
 */
export function e2ePorts(checkout: string, env: Record<string, string | undefined>) {
  const hash = createHash('sha256').update(checkout).digest().readUInt32BE()
  // Even, in 20000-29998, so one checkout's production port is never another's main port.
  const base = env.CI ? 4173 : 20000 + 2 * (hash % 5000)
  const main = Number(env.E2E_PORT ?? base)
  return { main, production: Number(env.E2E_PRODUCTION_PORT ?? main + 1) }
}
