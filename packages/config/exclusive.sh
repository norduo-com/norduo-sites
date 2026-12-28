#!/bin/sh
# Runs a command, one such run at a time on this machine, and keeps the machine awake meanwhile
# (awake.sh). Full checks running side by side in several worktrees starve each other into test
# timeouts.
#   sh packages/config/exclusive.sh <command> [<argument>...]
# Without `lockf` (CI, Linux) there is no lock and the command just runs.
#
# The lock file is this script's own. It must not be /tmp/norduo-check.lock, which people and
# other scripts lock by hand: holding that one here would deadlock under
# `lockf -k /tmp/norduo-check.lock pnpm check`, and on a command inside a check that locks it.
# No command inside a check should lock that file all the same: two sessions could still wait on
# each other, one holding it around `pnpm check`, the other's check asking for it.
# NORDUO_CHECK_HOLDS tells a nested run that a parent holds the lock already. Turbo only passes
# it to tasks because turbo.json lists it (globalPassThroughEnv).
# Browser runs take turns through here too, with a lock of their own (browser-turn.sh).
set -eu

lock=${NORDUO_CHECK_LOCK:-/tmp/norduo-pnpm-check.lock}
awake=$(dirname "$0")/awake.sh

if [ "${NORDUO_CHECK_HOLDS:-}" = "$lock" ] || ! command -v lockf >/dev/null 2>&1; then
  exec sh "$awake" "$@"
fi
# The holder says who it is beside the lock: its process, worktree folder and start time.
holder=$lock.holder
if ! lockf -k -t 0 "$lock" true 2>/dev/null; then
  # A missing file, or one left by a run whose process has gone, names nobody.
  who=
  if { read -r pid && read -r about; } 2>/dev/null <"$holder" && kill -0 "$pid" 2>/dev/null; then
    who=" ($about)"
  fi
  echo "Waiting for another ${NORDUO_CHECK_WHAT:-check} on this machine to finish$who..." >&2
fi
worktree=$(basename "$(CDPATH='' cd "$(dirname "$0")/../.." && pwd)")
# The file is written once the lock is held. $$ stays this run's process through the `exec`s.
NORDUO_CHECK_HOLDS=$lock exec lockf -k "$lock" sh -c '
  printf "%s\n%s\n" "$$" "$2, since $(date "+%d %b %H:%M")" 2>/dev/null >"$1"
  shift 2
  exec sh "$@"
' sh "$holder" "$worktree" "$awake" "$@"
