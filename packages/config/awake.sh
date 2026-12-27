#!/bin/sh
# Runs a command and keeps macOS awake until it ends: a check or an e2e run that sleeps midway
# fails on timeouts. Without `caffeinate` (CI, Linux) the command just runs.
#   sh packages/config/awake.sh <command> [<argument>...]
if command -v caffeinate >/dev/null 2>&1; then
  exec caffeinate -is "$@"
fi
exec "$@"
