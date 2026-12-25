#!/usr/bin/env bash
# Static check that no enterprise-licensed code is built or shipped. dev/check-image-licenses.sh checks the built image.
set -euo pipefail
cd "$(dirname "$0")/../.."
fail=0
say() { echo "FOUND: $*"; fail=1; }

# 1. No Dockerfile may copy enterprise packages or ee folders
for f in Dockerfile Dockerfile.*; do
  [ -f "$f" ] || continue
  if grep -nE "base-formula|packages/ee|src/ee" "$f" >/dev/null; then
    say "$f refers to enterprise packages or ee folders:"; grep -nE "base-formula|packages/ee|src/ee" "$f"
  fi
done

# 2. Apps must not depend on enterprise packages
if grep -nE "base-formula" apps/server/package.json apps/client/package.json pnpm-lock.yaml 2>/dev/null; then
  say "dependency on base-formula found"
fi
if ! grep -q "!packages/base-formula" pnpm-workspace.yaml; then
  say "pnpm-workspace.yaml does not exclude packages/base-formula"
fi

# 3. .dockerignore must exclude the ee folders and the package
for p in "apps/server/src/ee" "apps/client/src/ee" "packages/ee" "packages/base-formula"; do
  grep -qxF "$p" .dockerignore || say ".dockerignore does not list $p"
done

# 4. Own code must not import from ee folders
if grep -rnE "from ['\"].*/ee/|require\(['\"].*/ee/" apps/server/src/libredoc apps/client/src/libredoc 2>/dev/null | grep -v "^apps/client/src/libredoc/.*@/ee" | head -5 | grep . ; then
  say "own code imports from an ee folder (see above)"
fi

# 5. No enterprise-licensed files in the repository
while IFS= read -r p; do
  p="${p%%#*}"; p="$(printf '%s' "$p" | tr -d '[:space:]')"
  case "$p" in apps/*/src/ee|packages/ee|packages/base-formula) ;; *) continue ;; esac
  if [ -n "$(git ls-files -- "$p")" ]; then say "$p is committed (enterprise-licensed, see dev/upstream-ignore.txt)"; fi
done < dev/upstream-ignore.txt
for f in $(git ls-files | grep -E '(^|/)LICENSE[^/]*$'); do
  if grep -q "Docmost Enterprise License" "$f"; then say "$f contains the Docmost Enterprise License"; fi
done

[ "$fail" = 0 ] && echo "OK: no enterprise-licensed content in the build"
exit "$fail"
