#!/bin/sh
# Runs a Playwright command, one browser run at a time on this machine (exclusive.sh), and keeps
# the machine awake meanwhile. Browser suites running side by side in several worktrees starve
# each other, and other tests, into timeouts.
#   sh packages/config/browser-turn.sh <command> [<argument>...]
# The lock is not the one `pnpm check` takes, so a long browser run doesn't hold a check up.
# E2E_WAIT=0 runs at once, for a single spec. CI never waits.
set -eu

here=$(dirname "$0")
if [ -n "${CI:-}" ] || [ "${E2E_WAIT:-}" = 0 ]; then
  exec sh "$here/awake.sh" "$@"
fi
# Set here, not by the caller: turbo passes a task neither variable (turbo.json). So
# NORDUO_E2E_LOCK, which is for the tests, doesn't reach the scripts turbo runs.
NORDUO_CHECK_LOCK=${NORDUO_E2E_LOCK:-/tmp/norduo-pnpm-e2e.lock}
NORDUO_CHECK_WHAT='browser run'
export NORDUO_CHECK_LOCK NORDUO_CHECK_WHAT
exec sh "$here/exclusive.sh" "$@"
