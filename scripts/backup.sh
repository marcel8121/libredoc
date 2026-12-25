#!/usr/bin/env bash
# LibreDoc: backup of database and attachments from the running Compose stack, without downtime.
#
#   ./backup.sh [target folder]        default: ./backups/libredoc-<date>
#
# Backed up: db.dump (PostgreSQL, custom format), storage.tar.gz (attachments, logos), MANIFEST, SHA256SUMS
# Not backed up: .env with APP_SECRET. Keep APP_SECRET separately: without it, 2FA data and stored credentials (LDAP, SSO) are unusable after a restore.
# Optional encryption: BACKUP_PASSPHRASE_FILE=/path/to/passphrase ./backup.sh   (AES-256, files end in .enc)
# Needs docker-compose.yml (or compose.yaml) in this script's folder or its parent. Other files or project names:
#   COMPOSE="docker compose -f docker-compose.yml -f docker-compose.traefik.yml" ./backup.sh
set -euo pipefail
script_dir="$(cd "$(dirname "$0")" && pwd)"
COMPOSE="${COMPOSE:-docker compose}"
stamp="$(date +%Y%m%d-%H%M%S)"
dest="${1:-./backups/libredoc-$stamp}"
case "$dest" in /*) ;; *) dest="$PWD/$dest" ;; esac

if [ -f "$script_dir/docker-compose.yml" ] || [ -f "$script_dir/compose.yaml" ]; then
  cd "$script_dir"
else
  cd "$script_dir/.."
fi

$COMPOSE ps --status running --services 2>/dev/null | grep -qx db       || { echo "ERROR: service db is not running." >&2; exit 1; }
$COMPOSE ps --status running --services 2>/dev/null | grep -qx libredoc || { echo "ERROR: service libredoc is not running." >&2; exit 1; }

umask 077
mkdir -p "$dest"
dest="$(cd "$dest" && pwd)"

enc() {
  [ -n "${BACKUP_PASSPHRASE_FILE:-}" ] || return 0
  [ -r "$BACKUP_PASSPHRASE_FILE" ] || { echo "ERROR: BACKUP_PASSPHRASE_FILE is not readable." >&2; exit 1; }
  openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass "file:${BACKUP_PASSPHRASE_FILE}" -out "$1.enc" -in "$1"
  if [ -s "$1.enc" ]; then shred -u "$1" 2>/dev/null || unlink "$1"; else echo "ERROR: encryption failed." >&2; exit 1; fi
}

echo "1/3 Database ..."
$COMPOSE exec -T db pg_dump -U libredoc -d libredoc -Fc --no-owner > "$dest/db.dump"
[ -s "$dest/db.dump" ] || { echo "ERROR: database dump is empty." >&2; exit 1; }

echo "2/3 Attachments ..."
$COMPOSE exec -T libredoc tar -C /app/data/storage -czf - . > "$dest/storage.tar.gz"
tar -tzf "$dest/storage.tar.gz" >/dev/null || { echo "ERROR: attachment archive is damaged." >&2; exit 1; }

echo "3/3 Checksums ..."
cid="$($COMPOSE ps -q libredoc | head -1)"
image="$(docker inspect -f '{{.Config.Image}} {{.Image}}' "$cid" 2>/dev/null || true)"
{
  echo "libredoc-backup 1"
  echo "created=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "host=$(hostname)"
  echo "image=${image:-unknown}"
  echo "db_tables=$($COMPOSE exec -T db psql -U libredoc -d libredoc -Atc "select count(*) from information_schema.tables where table_schema='public'" | tr -d '[:space:]')"
  echo "pages=$($COMPOSE exec -T db psql -U libredoc -d libredoc -Atc "select count(*) from pages where deleted_at is null" | tr -d '[:space:]')"
  echo "users=$($COMPOSE exec -T db psql -U libredoc -d libredoc -Atc "select count(*) from users where deleted_at is null" | tr -d '[:space:]')"
  echo "encrypted=$([ -n "${BACKUP_PASSPHRASE_FILE:-}" ] && echo yes || echo no)"
} > "$dest/MANIFEST"

enc "$dest/db.dump"
enc "$dest/storage.tar.gz"
( cd "$dest" && sha256sum $(ls | grep -v '^SHA256SUMS$') > SHA256SUMS )
chmod 600 "$dest"/*

echo "Done: $dest"
ls -l "$dest" | tail -n +2
echo
echo "Reminder: APP_SECRET is NOT part of this backup. Store it separately."
