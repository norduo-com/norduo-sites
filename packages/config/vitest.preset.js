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
  },
}
