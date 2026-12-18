#!/usr/bin/env bash
# Smoke test a deployed copy of the web app.
# Usage: deploy/smoke.sh BASE_URL [EXPECTED_SHA]
# Retries for up to ~2 minutes (Pages and containers take a moment to come up).
set -euo pipefail
base="${1:?base url}"; base="${base%/}"
want="${2:-}"

fetch() { curl -fsS --max-time 10 "$base/$1"; }

for i in $(seq 1 24); do
  if fetch "" >/dev/null 2>&1; then break; fi
  echo "waiting for $base ($i)"; sleep 5
done

fail=0
check() { # path, grep pattern
  if fetch "$1" | grep -q "$2"; then echo "ok   /$1"; else echo "FAIL /$1 (expected: $2)"; fail=1; fi
}
check ""                     "<title>"
check "share.html"           "<html"
check "manifest.webmanifest" "\"name\""
check "sw.js"                "addEventListener"

if [ -n "$want" ]; then
  # Pages can serve the previous build for a short while after deploy.
  for i in $(seq 1 24); do
    got="$(fetch version.txt 2>/dev/null | tr -d '[:space:]' || true)"
    [ "$got" = "$want" ] && break
    echo "version is '${got:-none}', waiting for $want ($i)"; sleep 5
  done
  if [ "$got" = "$want" ]; then echo "ok   /version.txt = $want"; else echo "FAIL /version.txt = '${got:-none}', expected $want"; fail=1; fi
fi
exit $fail
