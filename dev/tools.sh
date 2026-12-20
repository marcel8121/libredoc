#!/usr/bin/env bash
# LibreDoc: Befehle im Werkzeug-Container ausfuehren (Node + pnpm), ohne lokale Installation.
# Beispiel: dev/tools.sh pnpm build
set -euo pipefail
cd "$(dirname "$0")/.."
export HOST_UID="$(id -u)" HOST_GID="$(id -g)"
exec docker compose -f dev/docker-compose.libredoc.yml --profile tools run --rm -T tools "$@"
