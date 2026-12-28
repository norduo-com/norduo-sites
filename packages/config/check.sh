#!/bin/sh
# `pnpm check`: lint, typecheck and unit tests of the packages, then the Prettier check CI runs.
# Everything runs to the end, so one failure doesn't hide another. Arguments go to turbo, such
# as `--filter berghald`.
started=$(date +%s)
status=0
turbo run lint typecheck test --continue --output-logs=errors-only "$@" || status=1
prettier --check . || status=1
# A Mac that slept mid-run (lid closed on battery) fails tests on timeouts that look like real
# failures. Elsewhere there is no kern.sleeptime, and nothing is said.
if [ "$status" -ne 0 ]; then
  slept=$(sysctl -n kern.sleeptime 2>/dev/null | sed -n 's/^{ sec = \([0-9]*\),.*/\1/p')
  if [ "${slept:-0}" -ge "$started" ]; then
    echo "The Mac slept during this run, which can fail tests on timeouts. Rerun the check." >&2
  fi
fi
exit "$status"
