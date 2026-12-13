#!/usr/bin/env bash
# Usage: smoke.sh <base url>. Run after a deploy.
# Fails if the home page isn't 200, may be kept by a browser, never comes from the edge cache, or
# links an /assets file that isn't 200, or if an unknown URL isn't a 404.
# A locked site (docs/ops.md, Lock a site) passes instead if its closed page is a 503 marked
# x-site-locked with noindex, and the deep health check is 200. A 503 without the mark fails.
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

header() { # <name>; its line in the last home page response, if sent
  grep -i "^$1:" "$tmp/headers" | tr -d '\r' || true
}

# The first request after a deploy renders the page; later ones come from the edge cache, whose
# headers the zone's settings can rewrite. So / is fetched until one is a cache hit, and every
# answer's cache-control is checked.
check_home() { # leaves the page in $tmp/home; 2 if the site is locked
  local status cache hit
  for _ in 1 2 3 4 5; do
    status=$(fetch / "$tmp/home" "$tmp/headers")
    hit=$(header cf-cache-status)
    echo "$status / ${hit:-(not from the edge cache)}"
    if [ "$status" = 503 ] && [ -n "$(header x-site-locked)" ]; then return 2; fi
    [ "$status" = 200 ] || return 1
    cache=$(header cache-control)
    if [[ $cache != *no-cache* ]]; then
      echo "browsers may keep / past the next deploy: ${cache:-no cache-control header}"
      return 1
    fi
    if [[ $hit == *HIT ]]; then return 0; fi
    sleep "${SMOKE_HIT_DELAY:-1}"
  done
  echo "/ never came from the edge cache"
  return 1
}

# A locked site has no page or assets to check: the Worker must still reach D1 and R2.
check_locked() {
  echo "the site is locked: checking the closed page and the health check"
  if [[ $(header x-robots-tag) != *noindex* ]]; then
    echo "the closed page may be indexed"
    return 1
  fi
  check 200 '/api/cms/health?deep=1'
}

smoke() { # one pass; every asset is checked, so the log names all that are missing
  local assets asset ok=0 home=0
  check_home || home=$?
  if ((home == 2)); then
    check_locked
    return
  fi
  ((home == 0)) || return 1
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
