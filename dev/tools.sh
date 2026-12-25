#!/usr/bin/env bash
# LibreDoc: runs commands in the tools container (Node + pnpm), no local installation needed.
# Example: dev/tools.sh pnpm build
set -euo pipefail
cd "$(dirname "$0")/.."
export HOST_UID="$(id -u)" HOST_GID="$(id -g)"
exec docker compose -f dev/docker-compose.libredoc.yml --profile tools run --rm -T tools "$@"
