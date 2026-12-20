#!/usr/bin/env bash
# LibreDoc: prueft, dass ein Release-Tag (vX.Y.Z) zur Versionsnummer im Quelltext passt (LIBREDOC_VERSION in brand.ts).
# Aufruf: dev/ci/check-version.sh v1.1.0      Ohne Argument wird nur die Versionsnummer ausgegeben.
set -euo pipefail
cd "$(dirname "$0")/../.."
file=apps/client/src/libredoc/branding/brand.ts
version="$(sed -n 's/^export const LIBREDOC_VERSION = "\(.*\)";$/\1/p' "$file")"
[ -n "$version" ] || { echo "LIBREDOC_VERSION nicht gefunden in $file"; exit 1; }
echo "$version"

# Die Kernversion im Quelltext muss zu dev/upstream-version.txt passen (Anzeige unter "Ueber LibreDoc")
up_src="$(sed -n 's/^export const UPSTREAM_VERSION = "\(.*\)";$/\1/p' "$file")"
up_file="$(tr -d '[:space:]' < dev/upstream-version.txt)"
if [ "$up_src" != "$up_file" ]; then
  echo "FEHLER: UPSTREAM_VERSION in $file ($up_src) passt nicht zu dev/upstream-version.txt ($up_file)" >&2
  exit 1
fi

if [ "${1:-}" != "" ]; then
  tag="${1#v}"
  if [ "$tag" != "$version" ]; then
    echo "FEHLER: Tag $1 passt nicht zu LIBREDOC_VERSION ($version) in $file" >&2
    exit 1
  fi
  echo "OK: Tag $1 passt zur Version"
fi
