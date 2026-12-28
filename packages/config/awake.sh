#!/bin/sh
# Runs a command and keeps an idle Mac awake until it ends: a check or an e2e run that sleeps
# midway fails on timeouts. Closing the lid on battery still sleeps it. Without `caffeinate`
# (CI, Linux) the command just runs.
#   sh packages/config/awake.sh <command> [<argument>...]
if command -v caffeinate >/dev/null 2>&1; then
  exec caffeinate -is "$@"
fi
exec "$@"
