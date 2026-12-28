import { defineConfig } from '@playwright/test'

import { e2ePorts } from './scripts/e2e-port'

// The production-mode smoke: same build as the main run, served as deployed (see
// e2e-production/serve.ts). Runs after the main run in `pnpm test:e2e`, on its own port and
// with its own empty D1 and R2.
const port = e2ePorts(import.meta.dirname, process.env).production
const state = '.wrangler/e2e-production'

export default defineConfig({
  testDir: './e2e-production',
  // Playwright empties its output folder first, which would delete the main run's failures.
  outputDir: 'test-results/production',
  fullyParallel: false,
  workers: 1,
  timeout: process.env.CI ? 30_000 : 120_000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI
    ? [['github'], ['./scripts/retry-report.ts', { run: 'production smoke' }]]
    : 'list',
  use: { baseURL: `http://localhost:${port}`, screenshot: 'only-on-failure' },
  webServer: {
    command: `rm -rf ${state} && wrangler d1 migrations apply berghald --local --persist-to ${state} && pnpm billing:seed active ${state} && tsx e2e-production/serve.ts`,
    env: { E2E_STATE: state, E2E_PORT: String(port) },
    port,
    // The default 60 s runs out while other worktrees load the computer.
    timeout: 180_000,
    // Never reuse: a dev-mode server on this port would make every check meaningless.
    reuseExistingServer: false,
  },
})
