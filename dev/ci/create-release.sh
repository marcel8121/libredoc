#!/usr/bin/env bash
# Creates (or updates) the GitHub release for a version tag and attaches the SBOM. Safe to run again.
#
#   dev/ci/create-release.sh v1.2.3 [sbom.cdx.json]
#
# Release text: the "## <version>" section of CHANGELOG.md.
# Needs the GitHub CLI (preinstalled on GitHub runners) and GH_TOKEN.
set -euo pipefail
cd "$(dirname "$0")/../.."
tag="${1:?usage: $0 <tag> [sbom-file]}"
sbom="${2:-}"
version="${tag#v}"
image="ghcr.io/${GITHUB_REPOSITORY,,}:${version}"
notes="$(mktemp)"

python3 - "$tag" "$version" "$image" "$notes" <<'PY'
import re, sys
tag, version, image, out = sys.argv[1:5]
text = ""
try:
    changelog = open("CHANGELOG.md", encoding="utf-8").read()
    m = re.search(r"^## " + re.escape(version) + r"\b.*?\n(.*?)(?=^## |\Z)", changelog, re.S | re.M)
    if m:
        text = m.group(1).strip()
except FileNotFoundError:
    pass
with open(out, "w", encoding="utf-8") as f:
    f.write(f"## LibreDoc {tag}\n\nImage: `{image}`\n\n{text}\n")
PY

if gh release view "$tag" >/dev/null 2>&1; then
  gh release edit "$tag" --title "LibreDoc ${tag}" --notes-file "$notes"
else
  gh release create "$tag" --title "LibreDoc ${tag}" --notes-file "$notes" --verify-tag
fi
if [ -n "$sbom" ] && [ -s "$sbom" ]; then
  cp "$sbom" "libredoc-${version}-sbom.cdx.json"
  gh release upload "$tag" "libredoc-${version}-sbom.cdx.json" --clobber
fi
