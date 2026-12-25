#!/usr/bin/env bash
# Client types and tests. Run after pnpm install.
set -uo pipefail
cd "$(dirname "$0")/../../apps/client" || exit 1
rc=0
echo "== tsc (client) =="
npx tsc --noEmit || rc=1
echo "== vitest (client) =="
npx vitest run --no-file-parallelism || rc=1
exit $rc
