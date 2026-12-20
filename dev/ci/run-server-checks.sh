#!/usr/bin/env bash
# LibreDoc: Server pruefen (Typen und Jest). Bekannte Upstream-Fehler (siehe docs/custom/architecture.md) sind erlaubt,
# jeder neue Fehler bricht ab. Aufruf aus dem Repo-Stamm, nach `pnpm build`.
set -uo pipefail
cd "$(dirname "$0")/../.."
known="$PWD/dev/ci/known-upstream-failures.txt"
cd apps/server
rc=0

echo "== tsc (Server) =="
tsc_out="$(npx tsc --noEmit -p tsconfig.json 2>&1 || true)"
expected='src/core/workspace/services/workspace.service.spec.ts(35,19): error TS2554: Expected 23 arguments, but got 20.'
unexpected="$(printf '%s\n' "$tsc_out" | grep -E 'error TS' | grep -vF "$expected" || true)"
if [ -n "$unexpected" ]; then echo "NEUE Typfehler:"; echo "$unexpected"; rc=1; else echo "OK (nur der bekannte Upstream-Fehler)"; fi

echo "== jest (Server) =="
log="$(mktemp)"
npx jest --ci --maxWorkers=2 >"$log" 2>&1 || true
clean() { sed 's/\x1b\[[0-9;]*m//g' "$1"; }
failing="$(clean "$log" | grep -E '^FAIL ' | sed 's/^FAIL //; s/ (.*//; s#^src/##' | sort -u)"
new="$(comm -23 <(printf '%s\n' "$failing" | grep . | sort -u) <(sort -u "$known") || true)"
passed="$(clean "$log" | grep -E '^Tests:' | head -1)"
echo "$passed"
if [ -n "$new" ]; then
  echo "NEUE fehlgeschlagene Suiten (nicht in dev/ci/known-upstream-failures.txt):"; echo "$new"
  clean "$log" | grep -E '●' | sort -u | head -40
  rc=1
fi
# Es muessen wirklich Tests gelaufen sein
# (ohne Pipe mit vorzeitig endendem Leser: unter pipefail koennte sonst ein falscher Fehler entstehen)
case "$passed" in *[1-9]*" passed"*) ;; *) echo "Keine bestandenen Tests gefunden"; rc=1 ;; esac
# Eine bekannte Suite, die plotzlich besteht, ist erfreulich: Liste aufraeumen
fixed="$(comm -13 <(printf '%s\n' "$failing" | grep . | sort -u) <(sort -u "$known") || true)"
[ -n "$fixed" ] && echo "Hinweis: diese bekannten Fehler treten nicht mehr auf, bitte aus der Liste streichen:" && echo "$fixed"
exit $rc
