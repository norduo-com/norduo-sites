import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

import { defineConfig, devices } from '@playwright/test'

import { e2ePorts } from './scripts/e2e-port'

// Stop before the run when .dev.vars is missing or lacks a key from .dev.vars.example.
execFileSync('sh', [join(import.meta.dirname, 'scripts/check-dev-vars.sh')], { stdio: 'inherit' })

// Each checkout has its own port; E2E_PORT overrides it.
const port = e2ePorts(import.meta.dirname, process.env).main
const e2eState = '.wrangler/e2e'
// Fewer workers, so worktrees running at the same time don't starve each other.
const workers = process.env.E2E_WORKERS
if (workers && !(Number(workers) >= 1))
  throw new Error(`E2E_WORKERS must be a number from 1, not "${workers}"`)
// Áskrift reseeds the local billing database, which other specs read at the same time
// (SQLITE_BUSY), so it has a project of its own that runs after the others. A failure in
// those skips it. Desktop only: the spec skips mobile itself.
const billing = /subscription\.spec/

export default defineConfig({
  ...(workers ? { workers: Number(workers) } : {}),
  testDir: './e2e',
  // Seeds seed/fixtures once the web server is up.
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: true,
  // Longer than the 30 s default locally, where other worktrees load the computer.
  timeout: process.env.CI ? 30_000 : 120_000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI
    ? [['github'], ['./scripts/retry-report.ts', { run: 'main run' }]]
    : 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'on-first-retry',
    // CI uploads these from a failed run, not the traces (.github/workflows/ci.yml).
    screenshot: 'only-on-failure',
    // A stored cookie choice, so the cookie bar doesn't cover other tests' click targets;
    // consent.spec.ts clears it.
    storageState: {
      cookies: [
        {
          name: 'berghald_samthykki',
          value: 'necessary',
          domain: 'localhost',
          path: '/',
          expires: 4102444800,
          httpOnly: false,
          secure: false,
          sameSite: 'Lax',
        },
      ],
      origins: [],
    },
  },
  projects: [
    { name: 'desktop', testIgnore: billing, use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', testIgnore: billing, use: { ...devices['Pixel 7'] } },
    // Safari can't encode WebP, so photo upload takes the JPEG path there (issue #27), and it
    // only loads a video's frames once it has played, so the poster still needs a play first.
    {
      name: 'webkit',
      testMatch: /photos\.spec|gallery\.spec/,
      use: { ...devices['Desktop Safari'] },
    },
    {
      name: 'iphone',
      testMatch: /photos\.spec|gallery\.spec/,
      use: { ...devices['iPhone 15'] },
    },
    {
      name: 'subscription',
      testMatch: billing,
      dependencies: ['desktop', 'mobile', 'webkit', 'iphone'],
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  // The build must contain .dev.vars (ENVIRONMENT=development): it turns off the Access
  // check and the page cache. CI copies .dev.vars.example before building.
  webServer: {
    // Each run starts from an empty D1 and R2 of its own, as on CI, so leftovers from a
    // previous run can't pass or fail a test. `pnpm dev` keeps its data in .wrangler/state.
    command: `rm -rf ${e2eState} && wrangler d1 migrations apply berghald --local --persist-to ${e2eState} && pnpm billing:seed active ${e2eState} && pnpm preview --port ${String(port)} --strictPort`,
    env: { E2E_STATE: e2eState },
    port,
    // The default 60 s runs out while other worktrees load the computer.
    timeout: 180_000,
    // Never reuse: a server this run didn't start may hold another checkout's build and data.
    reuseExistingServer: false,
  },
})
