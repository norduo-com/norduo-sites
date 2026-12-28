import { createHash } from 'node:crypto'

import { defineConfig, devices } from '@playwright/test'

// Each checkout has its own port. Berghald's suite takes E2E_PORT and the one above it, and
// turbo runs both at once, so this one takes the second above.
const hash = createHash('sha256')
  .update(import.meta.dirname)
  .digest()
  .readUInt32BE()
const port = process.env.E2E_PORT
  ? Number(process.env.E2E_PORT) + 2
  : process.env.CI
    ? 4180
    : 30000 + (hash % 10000)
// The server reads it, and Playwright loads this file again in every worker.
const env = { E2E_PORT: String(port) }

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  // Longer than the 30 s default locally, where other worktrees load the computer.
  timeout: process.env.CI ? 30_000 : 120_000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${String(port)}`,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    timezoneId: 'Atlantic/Reykjavik',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'tsx scripts/serve.ts',
    env,
    // Fails if the port is taken, so a server from another checkout is never tested.
    wait: { stdout: /Ready on/ },
  },
})
