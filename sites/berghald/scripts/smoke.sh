#!/usr/bin/env bash
# Usage: smoke.sh <base url>. Run after a deploy.
# Fails if the home page isn't 200, may be kept by a browser, or links an /assets file that isn't
# 200, or if an unknown URL isn't a 404.
# For a few seconds after a deploy a request can still reach the previous version, whose page links
# files the new one doesn't have. So a failed pass is run again, starting from a freshly fetched
# home page, and the script fails only if no whole pass succeeds.
set -euo pipefail
base=${1%/}
attempts=${SMOKE_ATTEMPTS:-6}
delay=${SMOKE_RETRY_DELAY:-10}

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

fetch() { # <path> <body file> <headers file>; prints the status, 000 if the transfer failed
  local status
  status=$(curl -s -o "$2" -D "$3" -w '%{http_code}' --max-time 20 "$base$1") || status=000
  echo "$status"
}

check() { # <expected status> <path>
  local status
  status=$(fetch "$2" /dev/null /dev/null)
  echo "$status $2"
  [ "$status" = "$1" ]
}

# Fetched twice, as the first request after a deploy renders the page and the second is normally
# served from the edge cache, which sends its own headers.
check_home() { # leaves the page in $tmp/home
  local status cache
  for _ in 1 2; do
    status=$(fetch / "$tmp/home" "$tmp/headers")
    echo "$status /"
    [ "$status" = 200 ] || return 1
    cache=$(grep -i '^cache-control:' "$tmp/headers" | tr -d '\r' || true)
    if [[ $cache != *no-cache* ]]; then
      echo "browsers may keep / past the next deploy: ${cache:-no cache-control header}"
      return 1
    fi
  done
}

smoke() { # one pass; every asset is checked, so the log names all that are missing
  local assets asset ok=0
  check_home || return 1
  assets=$(grep -oE '/assets/[^"'"'"' )]+\.(css|js)' "$tmp/home" | sort -u || true)
  [ -n "$assets" ] || { echo "no /assets links on $base/"; return 1; }
  for asset in $assets; do check 200 "$asset" || ok=1; done
  check 404 /smoke-test-missing-page || ok=1
  return $ok
}

for ((attempt = 1; attempt <= attempts; attempt++)); do
  if smoke; then exit 0; fi
  if ((attempt < attempts)); then
    echo "attempt $attempt of $attempts failed, retrying in ${delay}s"
    sleep "$delay"
  fi
done
echo "smoke test failed after $attempts attempts"
exit 1
