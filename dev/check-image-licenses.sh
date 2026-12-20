#!/usr/bin/env bash
# LibreDoc: Prueft ein gebautes Image darauf, dass kein Enterprise-lizenzierter Code (Docmost Enterprise License) enthalten ist.
# Aufruf: dev/check-image-licenses.sh [image]   (Standard: libredoc:dev). Rueckgabe 0 = sauber, 1 = Fund.
# Grundlage: docs/custom/architecture.md (ee-Ordner und Enterprise-Pakete werden nie gebaut und nie ausgeliefert).
set -euo pipefail
IMAGE="${1:-libredoc:dev}"
fail=0
out="$(docker run --rm --entrypoint sh "$IMAGE" -c '
  # 1. Ordner/Pakete, die bekanntermassen Enterprise-lizenziert sind
  find /app -path "*/node_modules" -prune -o \( -type d \( -name ee -o -name base-formula \) -print \) 2>/dev/null
  # 2. Lizenztext der Enterprise License in irgendeiner Datei ausserhalb von node_modules
  grep -rIl "Docmost Enterprise License" /app --exclude-dir=node_modules 2>/dev/null || true
')"
if [ -n "$out" ]; then
  echo "FUND: Enterprise-lizenzierte Inhalte im Image $IMAGE:"; echo "$out"; fail=1
else
  echo "OK: keine Enterprise-lizenzierten Inhalte im Image $IMAGE"
fi
exit $fail
