#!/usr/bin/env bash
# Checks a release tag (vX.Y.Z) against LIBREDOC_VERSION in brand.ts. Without an argument it prints the version.
set -euo pipefail
cd "$(dirname "$0")/../.."
file=apps/client/src/libredoc/branding/brand.ts
version="$(sed -n 's/^export const LIBREDOC_VERSION = "\(.*\)";$/\1/p' "$file")"
[ -n "$version" ] || { echo "LIBREDOC_VERSION not found in $file"; exit 1; }
echo "$version"

up_src="$(sed -n 's/^export const UPSTREAM_VERSION = "\(.*\)";$/\1/p' "$file")"
up_file="$(tr -d '[:space:]' < dev/upstream-version.txt)"
if [ "$up_src" != "$up_file" ]; then
  echo "ERROR: UPSTREAM_VERSION in $file ($up_src) does not match dev/upstream-version.txt ($up_file)" >&2
  exit 1
fi

if [ "${1:-}" != "" ]; then
  tag="${1#v}"
  if [ "$tag" != "$version" ]; then
    echo "ERROR: tag $1 does not match LIBREDOC_VERSION ($version) in $file" >&2
    exit 1
  fi
  echo "OK: tag $1 matches the version"
fi
