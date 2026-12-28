// The settings every package's Vitest config merges with `mergeConfig`. Tests run beside other
// packages' tests, and other worktrees', where a slow start reads as a failure.
export default {
  test: {
    // Miniflare, Sharp and spawned processes take seconds on CI runners and busy computers.
    testTimeout: 20_000,
    // Miniflare starts in `beforeAll`; a hook that times out skips the whole file.
    hookTimeout: 60_000,
    // Passing tests log expected errors, which bury a real failure's output.
    // `--silent=false` shows them.
    silent: 'passed-only',
    // Failures and the summary only, so a failed `pnpm check` isn't cut off under a list of what
    // passed. Vitest does this by itself for an agent, but turbo hides that from a task. CI keeps
    // the default, with its annotations. `--reporter=default` shows everything.
    ...(process.env.CI ? {} : { reporters: ['minimal'] }),
  },
}
