#!/usr/bin/env bash
# Creates or updates the GitHub release for a version tag and attaches the SBOM. Safe to run again.
#
#   dev/ci/create-release.sh v1.2.3 [sbom.cdx.json]
#
# Release text: the message of the annotated tag. Needs the GitHub CLI and GH_TOKEN.
set -euo pipefail
cd "$(dirname "$0")/../.."
tag="${1:?usage: $0 <tag> [sbom-file]}"
sbom="${2:-}"
version="${tag#v}"
image="ghcr.io/${GITHUB_REPOSITORY,,}:${version}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# The checkout may have replaced the annotated tag with a lightweight one.
git fetch -q --force origin "refs/tags/${tag}:refs/tags/${tag}"
text=""
if [ "$(git cat-file -t "refs/tags/${tag}")" = "tag" ]; then text="$(git tag -l --format='%(contents:body)' "$tag")"; fi
printf 'Image: %s\n\n%s\n' "\`${image}\`" "$text" >"$work/notes.md"

if gh release view "$tag" >/dev/null 2>&1; then
  gh release edit "$tag" --title "LibreDoc ${version}" --notes-file "$work/notes.md"
else
  gh release create "$tag" --title "LibreDoc ${version}" --notes-file "$work/notes.md" --verify-tag
fi
if [ -n "$sbom" ] && [ -s "$sbom" ]; then
  cp "$sbom" "$work/libredoc-${version}-sbom.cdx.json"
  gh release upload "$tag" "$work/libredoc-${version}-sbom.cdx.json" --clobber
fi
