#!/usr/bin/env bash
# Server types and tests; only the known upstream failures are allowed. Run after pnpm build.
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1
known="$PWD/dev/ci/known-upstream-failures.txt"
cd apps/server || exit 1
rc=0

echo "== tsc (server) =="
tsc_out="$(npx tsc --noEmit -p tsconfig.json 2>&1 || true)"
expected='src/core/workspace/services/workspace.service.spec.ts(35,19): error TS2554: Expected 23 arguments, but got 20.'
unexpected="$(printf '%s\n' "$tsc_out" | grep -E 'error TS' | grep -vF "$expected" || true)"
if [ -n "$unexpected" ]; then echo "NEW type errors:"; echo "$unexpected"; rc=1; else echo "OK (only the known upstream error)"; fi

echo "== jest (server) =="
log="$(mktemp)"
npx jest --ci --maxWorkers=2 >"$log" 2>&1 || true
clean() { sed 's/\x1b\[[0-9;]*m//g' "$1"; }
failing="$(clean "$log" | grep -E '^FAIL ' | sed 's/^FAIL //; s/ (.*//; s#^src/##' | sort -u)"
new="$(comm -23 <(printf '%s\n' "$failing" | grep . | sort -u) <(sort -u "$known") || true)"
passed="$(clean "$log" | grep -E '^Tests:' | head -1)"
echo "$passed"
if [ -n "$new" ]; then
  echo "NEW failing suites (not in dev/ci/known-upstream-failures.txt):"; echo "$new"
  clean "$log" | grep -E '●' | sort -u | head -40
  rc=1
fi
# Tests must really have run.
case "$passed" in *[1-9]*" passed"*) ;; *) echo "No passed tests found"; rc=1 ;; esac
fixed="$(comm -13 <(printf '%s\n' "$failing" | grep . | sort -u) <(sort -u "$known") || true)"
[ -n "$fixed" ] && echo "Note: these known failures no longer occur, please remove them from the list:" && echo "$fixed"
exit $rc
