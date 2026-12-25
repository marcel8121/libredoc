#!/usr/bin/env bash
# Image build decisions, shared by both image workflows.
#
#   dev/ci/image-tags.sh plan                       prints build=true|false and version=...
#   dev/ci/image-tags.sh tags <image> <main-branch> prints one image reference per line
set -euo pipefail
cd "$(dirname "$0")/../.."
short="$(git rev-parse --short=8 HEAD)"
ref_type="${GITHUB_REF_TYPE:-branch}"

case "${1:-}" in
  plan)
    build=true
    version="edge-${short}"
    if [ "$ref_type" = "tag" ]; then
      dev/ci/check-version.sh "${GITHUB_REF_NAME:?}" >&2
      version="${GITHUB_REF_NAME#v}"
    elif [ "${GITHUB_EVENT_NAME:-}" = "push" ] && [ -n "$(git tag --points-at HEAD --list 'v[0-9]*.[0-9]*.[0-9]*')" ]; then
      echo "This commit has a version tag; the tag run builds it." >&2
      build=false
    fi
    printf 'build=%s\nversion=%s\n' "$build" "$version"
    ;;
  tags)
    image="${2:?image missing}"
    branch="${3:?branch missing}"
    edge=true
    if [ "$ref_type" = "tag" ]; then
      v="${GITHUB_REF_NAME#v}"
      printf '%s\n' "${image}:${v}" "${image}:${v%.*}" "${image}:${v%%.*}" "${image}:latest"
      # A release of the branch head is also the newest edge build.
      [ "$(git ls-remote origin "refs/heads/${branch}" | cut -f1)" = "$(git rev-parse HEAD)" ] || edge=false
    fi
    if [ "$edge" = "true" ]; then printf '%s\n' "${image}:edge" "${image}:sha-${short}"; fi
    ;;
  *)
    echo "usage: $0 plan | tags <image> <main-branch>" >&2
    exit 2
    ;;
esac
