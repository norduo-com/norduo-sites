import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  // Longer than the 30 s default locally, where other worktrees load the computer.
  timeout: process.env.CI ? 30_000 : 120_000,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: { screenshot: 'only-on-failure' },
})
