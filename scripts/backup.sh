#!/usr/bin/env bash
# LibreDoc: Sicherung (Datenbank + Anhaenge) des laufenden Compose-Stacks, ohne Ausfall.
#
#   ./backup.sh [Zielordner]          Standard: ./backups/libredoc-<Datum>
#
# Was gesichert wird:     db.dump (PostgreSQL, Format "custom"), storage.tar.gz (Anhaenge, Logos), MANIFEST, SHA256SUMS
# Was NICHT gesichert wird: die .env mit APP_SECRET. Bewahren Sie APP_SECRET getrennt auf: ohne ihn sind 2FA-Daten und gespeicherte
#                           Zugangsdaten (LDAP, SSO) nach einer Wiederherstellung unbrauchbar.
# Optional verschluesseln:  BACKUP_PASSPHRASE_FILE=/pfad/zur/passphrase ./backup.sh   (AES-256, Dateien enden auf .enc)
# Erwartet:                 docker compose im Ordner dieses Skripts (Dateien docker-compose.yml, .env). Weitere Compose-Dateien/Projektnamen:
#                           COMPOSE="docker compose -f docker-compose.yml -f docker-compose.traefik.yml" ./backup.sh
set -euo pipefail
cd "$(dirname "$0")"
COMPOSE="${COMPOSE:-docker compose}"
stamp="$(date +%Y%m%d-%H%M%S)"
dest="${1:-./backups/libredoc-$stamp}"

$COMPOSE ps --status running --services 2>/dev/null | grep -qx db       || { echo "FEHLER: Dienst db laeuft nicht." >&2; exit 1; }
$COMPOSE ps --status running --services 2>/dev/null | grep -qx libredoc || { echo "FEHLER: Dienst libredoc laeuft nicht." >&2; exit 1; }

umask 077
mkdir -p "$dest"
dest="$(cd "$dest" && pwd)"

enc() {  # Datei verschluesseln, wenn eine Passphrase-Datei angegeben ist
  [ -n "${BACKUP_PASSPHRASE_FILE:-}" ] || return 0
  [ -r "$BACKUP_PASSPHRASE_FILE" ] || { echo "FEHLER: BACKUP_PASSPHRASE_FILE ist nicht lesbar." >&2; exit 1; }
  openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass "file:${BACKUP_PASSPHRASE_FILE}" -out "$1.enc" -in "$1"
  # Klartext nur entfernen, wenn die verschluesselte Datei existiert und nicht leer ist
  if [ -s "$1.enc" ]; then shred -u "$1" 2>/dev/null || unlink "$1"; else echo "FEHLER: Verschluesselung fehlgeschlagen." >&2; exit 1; fi
}

echo "1/3 Datenbank ..."
$COMPOSE exec -T db pg_dump -U libredoc -d libredoc -Fc --no-owner > "$dest/db.dump"
[ -s "$dest/db.dump" ] || { echo "FEHLER: Datenbanksicherung ist leer." >&2; exit 1; }

echo "2/3 Anhaenge ..."
$COMPOSE exec -T libredoc tar -C /app/data/storage -czf - . > "$dest/storage.tar.gz"
tar -tzf "$dest/storage.tar.gz" >/dev/null || { echo "FEHLER: Anhang-Archiv ist beschaedigt." >&2; exit 1; }

echo "3/3 Pruefsummen ..."
cid="$($COMPOSE ps -q libredoc | head -1)"
image="$(docker inspect -f '{{.Config.Image}} {{.Image}}' "$cid" 2>/dev/null || true)"
{
  echo "libredoc-backup 1"
  echo "created=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "host=$(hostname)"
  echo "image=${image:-unbekannt}"
  echo "db_tables=$($COMPOSE exec -T db psql -U libredoc -d libredoc -Atc "select count(*) from information_schema.tables where table_schema='public'" | tr -d '[:space:]')"
  echo "pages=$($COMPOSE exec -T db psql -U libredoc -d libredoc -Atc "select count(*) from pages where deleted_at is null" | tr -d '[:space:]')"
  echo "users=$($COMPOSE exec -T db psql -U libredoc -d libredoc -Atc "select count(*) from users where deleted_at is null" | tr -d '[:space:]')"
  echo "encrypted=$([ -n "${BACKUP_PASSPHRASE_FILE:-}" ] && echo yes || echo no)"
} > "$dest/MANIFEST"

enc "$dest/db.dump"
enc "$dest/storage.tar.gz"
( cd "$dest" && sha256sum $(ls | grep -v '^SHA256SUMS$') > SHA256SUMS )
chmod 600 "$dest"/*

echo "Fertig: $dest"
ls -l "$dest" | tail -n +2
echo
echo "Erinnerung: APP_SECRET steht NICHT in der Sicherung. Getrennt aufbewahren."
