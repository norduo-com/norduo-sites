#!/bin/sh
# `pnpm check`: lint, typecheck and unit tests of the packages, then the Prettier check CI runs.
# Everything runs to the end, so one failure doesn't hide another. Arguments go to turbo, such
# as `--filter berghald`.
status=0
turbo run lint typecheck test --continue --output-logs=errors-only "$@" || status=1
prettier --check . || status=1
exit "$status"
