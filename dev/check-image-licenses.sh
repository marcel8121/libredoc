#!/usr/bin/env bash
# Checks a built image for enterprise-licensed code: dev/check-image-licenses.sh [image]   (default: libredoc:dev)
set -euo pipefail
IMAGE="${1:-libredoc:dev}"
fail=0
out="$(docker run --rm --entrypoint sh "$IMAGE" -c '
  # 1. Folders and packages known to be enterprise-licensed
  find /app -path "*/node_modules" -prune -o \( -type d \( -name ee -o -name base-formula \) -print \) 2>/dev/null
  # 2. Enterprise License text in any file outside node_modules
  grep -rIl "Docmost Enterprise License" /app --exclude-dir=node_modules 2>/dev/null || true
')"
if [ -n "$out" ]; then
  echo "FOUND: enterprise-licensed content in image $IMAGE:"; echo "$out"; fail=1
else
  echo "OK: no enterprise-licensed content in image $IMAGE"
fi
exit $fail
