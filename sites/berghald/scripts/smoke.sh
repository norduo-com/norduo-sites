#!/usr/bin/env bash
# Usage: smoke.sh <base url>. Run after a deploy.
# Fails if the home page or any /assets file it links isn't 200 (a page cached from an older
# deploy links hashed files that no longer exist), or if an unknown URL isn't a 404.
set -euo pipefail
base=${1%/}
fail=0

fetch_status() { # <path>
  curl -s -o /dev/null -w '%{http_code}' --retry 3 --retry-all-errors "$base$1"
}

check() { # <expected status> <path>
  local status
  status=$(fetch_status "$2")
  # A hashed asset can 404 for a moment while the new version rolls out to every data centre,
  # so an /assets file that 404s is tried once more after a pause.
  if [ "$status" = 404 ] && [ "$1" = 200 ] && [[ $2 == /assets/* ]]; then
    echo "404 $2, retrying in ${SMOKE_RETRY_DELAY:-30}s"
    sleep "${SMOKE_RETRY_DELAY:-30}"
    status=$(fetch_status "$2")
  fi
  echo "$status $2"
  [ "$status" = "$1" ] || fail=1
}

html=$(curl -sf --retry 3 --retry-all-errors "$base/")
assets=$(grep -oE '/assets/[^"'"'"' )]+\.(css|js)' <<<"$html" | sort -u)
[ -n "$assets" ] || { echo "no /assets links on $base/"; exit 1; }

check 200 /
for a in $assets; do check 200 "$a"; done
check 404 /smoke-test-missing-page

exit $fail
