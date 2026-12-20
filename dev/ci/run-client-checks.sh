#!/usr/bin/env bash
# LibreDoc: Client pruefen (Typen und Vitest). Aufruf aus dem Repo-Stamm, nach `pnpm install`.
set -uo pipefail
cd "$(dirname "$0")/../../apps/client"
rc=0
echo "== tsc (Client) =="
npx tsc --noEmit || rc=1
echo "== vitest (Client) =="
npx vitest run --no-file-parallelism || rc=1
exit $rc
