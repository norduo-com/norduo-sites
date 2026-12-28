#!/bin/sh
# Runs two commands, the second also when the first fails, and fails if either did. Berghald's
# two end-to-end runs: a failure in one, a flake included, must not hide the other.
#   sh packages/config/run-both.sh <command> <command> [<argument>...]
# Each command is shell code, with the arguments after them as its "$@". Ctrl-C stops both.
set -u

trap 'exit 130' INT TERM
first=$1
second=$2
shift 2
status=0
sh -c "$first" sh "$@" || status=$?
sh -c "$second" sh "$@" || status=$?
exit "$status"
