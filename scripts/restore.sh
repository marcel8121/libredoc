#!/usr/bin/env bash
# LibreDoc: restore from a backup made by backup.sh. REPLACES the existing database and all attachments.
#
#   ./restore.sh <backup folder> [--yes]
#
# Flow: verify checksums (on mismatch abort, nothing is changed) -> stop LibreDoc -> recreate and load the database
#       -> replace attachments -> start LibreDoc -> health check.
# Needs: the stack exists (docker compose up -d db redis is enough), .env with the SAME APP_SECRET as at backup time.
# Encrypted backup: BACKUP_PASSPHRASE_FILE=/path/to/passphrase ./restore.sh <folder>
set -euo pipefail
src="${1:-}"; yes="${2:-}"
[ -n "$src" ] && [ -d "$src" ] || { echo "Usage: $0 <backup folder> [--yes]" >&2; exit 2; }
src="$(cd "$src" && pwd)"
script_dir="$(cd "$(dirname "$0")" && pwd)"
COMPOSE="${COMPOSE:-docker compose}"

if [ -f "$script_dir/docker-compose.yml" ] || [ -f "$script_dir/compose.yaml" ]; then
  cd "$script_dir"
else
  cd "$script_dir/.."
fi

echo "== Checksums =="
( cd "$src" && sha256sum -c SHA256SUMS ) || { echo "ERROR: checksums do not match. The backup is damaged or has been modified. Aborted, nothing was changed." >&2; exit 1; }
head -1 "$src/MANIFEST" | grep -q '^libredoc-backup 1$' || { echo "ERROR: unknown backup format." >&2; exit 1; }
echo; sed 's/^/   /' "$src/MANIFEST"; echo

if [ "$yes" != "--yes" ]; then
  echo "WARNING: the database and attachments of this stack will be REPLACED."
  read -r -p "Type \"yes\" to continue: " answer || answer=""
  [ "$answer" = "yes" ] || { echo "Aborted."; exit 1; }
fi

umask 077
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
plain() {
  local f="$1"
  if [ -f "$src/$f.enc" ]; then
    [ -n "${BACKUP_PASSPHRASE_FILE:-}" ] || { echo "ERROR: backup is encrypted, BACKUP_PASSPHRASE_FILE is missing." >&2; exit 1; }
    openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass "file:${BACKUP_PASSPHRASE_FILE}" -in "$src/$f.enc" -out "$tmp/$f" \
      || { echo "ERROR: decryption failed (wrong passphrase?)." >&2; exit 1; }
    echo "$tmp/$f"
  else
    echo "$src/$f"
  fi
}
dump="$(plain db.dump)"; files="$(plain storage.tar.gz)"
tar -tzf "$files" >/dev/null || { echo "ERROR: attachment archive is damaged." >&2; exit 1; }

echo "== Stopping LibreDoc =="
$COMPOSE up -d db redis >/dev/null
$COMPOSE stop libredoc >/dev/null 2>&1 || true
for i in $(seq 1 30); do $COMPOSE exec -T db pg_isready -U libredoc -d postgres >/dev/null 2>&1 && break; sleep 2; done

echo "== Replacing database =="
$COMPOSE exec -T db psql -U libredoc -d postgres -v ON_ERROR_STOP=1 -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='libredoc' AND pid <> pg_backend_pid();" >/dev/null
$COMPOSE exec -T db psql -U libredoc -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS libredoc;" -c "CREATE DATABASE libredoc OWNER libredoc;" >/dev/null
$COMPOSE exec -T db pg_restore -U libredoc -d libredoc --no-owner --exit-on-error < "$dump"

echo "== Replacing attachments =="
$COMPOSE run --rm --no-deps -T --entrypoint sh libredoc -c 'find /app/data/storage -mindepth 1 -delete && tar -xzf - -C /app/data/storage' < "$files"

echo "== Starting LibreDoc =="
$COMPOSE up -d libredoc >/dev/null
ok=0
for i in $(seq 1 45); do
  if $COMPOSE exec -T libredoc curl -fsS http://localhost:3000/api/health >/dev/null 2>&1; then ok=1; break; fi
  sleep 4
done
[ "$ok" = 1 ] || { echo "ERROR: LibreDoc is not healthy after the restore. Logs: $COMPOSE logs libredoc" >&2; exit 1; }
echo "Done. Restored from: $src"
echo "Note: with a different APP_SECRET than at backup time, 2FA data and stored credentials (LDAP, SSO) are unusable."
