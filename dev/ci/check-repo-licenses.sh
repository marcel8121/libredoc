#!/usr/bin/env bash
# LibreDoc: statische Pruefung am Quelltext, dass kein Enterprise-lizenzierter Code gebaut oder ausgeliefert wird.
# Laeuft in jeder CI (ohne Docker). Das gebaute Image prueft zusaetzlich dev/check-image-licenses.sh.
# Grundlage: docs/custom/architecture.md, Abschnitt "Enterprise-lizenzierte Pakete".
set -euo pipefail
cd "$(dirname "$0")/../.."
fail=0
say() { echo "FUND: $*"; fail=1; }

# 1. Kein Dockerfile darf Enterprise-Pakete oder ee-Ordner kopieren
for f in Dockerfile Dockerfile.*; do
  [ -f "$f" ] || continue
  if grep -nE "base-formula|packages/ee|src/ee" "$f" >/dev/null; then
    say "$f verweist auf Enterprise-Pakete oder ee-Ordner:"; grep -nE "base-formula|packages/ee|src/ee" "$f"
  fi
done

# 2. Apps duerfen nicht von Enterprise-Paketen abhaengen (package.json, Lockdatei, Workspace)
if grep -nE "base-formula" apps/server/package.json apps/client/package.json pnpm-lock.yaml 2>/dev/null; then
  say "Abhaengigkeit von base-formula gefunden"
fi
if ! grep -q "!packages/base-formula" pnpm-workspace.yaml; then
  say "pnpm-workspace.yaml schliesst packages/base-formula nicht aus"
fi

# 3. .dockerignore muss die ee-Ordner und das Paket ausschliessen
for p in "apps/server/src/ee" "apps/client/src/ee" "packages/ee" "packages/base-formula"; do
  grep -qxF "$p" .dockerignore || say ".dockerignore enthaelt $p nicht"
done

# 4. Eigener Code darf nicht aus ee-Ordnern importieren
if grep -rnE "from ['\"].*/ee/|require\(['\"].*/ee/" apps/server/src/libredoc apps/client/src/libredoc 2>/dev/null | grep -v "^apps/client/src/libredoc/.*@/ee" | head -5 | grep . ; then
  say "Import aus einem ee-Ordner im eigenen Code (siehe oben)"
fi

# 5. Enterprise-lizenzierte Dateien duerfen nicht im Repository liegen (Pfade aus dev/upstream-ignore.txt, LICENSE-Dateien mit Enterprise-Text)
while IFS= read -r p; do
  p="${p%%#*}"; p="$(printf '%s' "$p" | tr -d '[:space:]')"
  case "$p" in apps/*/src/ee|packages/ee|packages/base-formula) ;; *) continue ;; esac
  if [ -n "$(git ls-files -- "$p")" ]; then say "$p ist im Repository eingecheckt (Enterprise-lizenziert, siehe dev/upstream-ignore.txt)"; fi
done < dev/upstream-ignore.txt
for f in $(git ls-files | grep -E '(^|/)LICENSE[^/]*$'); do
  if grep -q "Docmost Enterprise License" "$f"; then say "$f enthaelt die Docmost-Enterprise-Lizenz"; fi
done

[ "$fail" = 0 ] && echo "OK: keine Enterprise-lizenzierten Inhalte im Bauprozess"
exit "$fail"
