#!/usr/bin/env bash
# LibreDoc: Wiederherstellung aus einer Sicherung von backup.sh. ERSETZT die vorhandene Datenbank und alle Anhaenge.
#
#   ./restore.sh <Sicherungsordner> [--yes]
#
# Ablauf: Pruefsummen pruefen (bei Abweichung Abbruch, es wird nichts veraendert) -> LibreDoc anhalten -> Datenbank neu anlegen und einspielen
#         -> Anhaenge ersetzen -> LibreDoc starten -> Gesundheitspruefung.
# Voraussetzung: Stack ist angelegt (docker compose up -d db redis genuegt), .env mit DEMSELBEN APP_SECRET wie bei der Sicherung.
# Verschluesselte Sicherung: BACKUP_PASSPHRASE_FILE=/pfad/zur/passphrase ./restore.sh <Ordner>
set -euo pipefail
cd "$(dirname "$0")"
COMPOSE="${COMPOSE:-docker compose}"
src="${1:-}"; yes="${2:-}"
[ -n "$src" ] && [ -d "$src" ] || { echo "Aufruf: $0 <Sicherungsordner> [--yes]" >&2; exit 2; }
src="$(cd "$src" && pwd)"

echo "== Pruefsummen =="
( cd "$src" && sha256sum -c SHA256SUMS ) || { echo "FEHLER: Pruefsummen stimmen nicht. Sicherung ist beschaedigt oder veraendert. Abbruch, nichts wurde veraendert." >&2; exit 1; }
head -1 "$src/MANIFEST" | grep -q '^libredoc-backup 1$' || { echo "FEHLER: unbekanntes Sicherungsformat." >&2; exit 1; }
echo; sed 's/^/   /' "$src/MANIFEST"; echo

if [ "$yes" != "--yes" ]; then
  echo "ACHTUNG: Datenbank und Anhaenge dieses Stacks werden ERSETZT."
  read -r -p "Zum Fortfahren \"ja\" eingeben: " answer || answer=""
  [ "$answer" = "ja" ] || { echo "Abgebrochen."; exit 1; }
fi

umask 077
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
plain() {  # liefert den Pfad der entschluesselten Datei
  local f="$1"
  if [ -f "$src/$f.enc" ]; then
    [ -n "${BACKUP_PASSPHRASE_FILE:-}" ] || { echo "FEHLER: Sicherung ist verschluesselt, BACKUP_PASSPHRASE_FILE fehlt." >&2; exit 1; }
    openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass "file:${BACKUP_PASSPHRASE_FILE}" -in "$src/$f.enc" -out "$tmp/$f" \
      || { echo "FEHLER: Entschluesselung fehlgeschlagen (falsche Passphrase?)." >&2; exit 1; }
    echo "$tmp/$f"
  else
    echo "$src/$f"
  fi
}
dump="$(plain db.dump)"; files="$(plain storage.tar.gz)"
tar -tzf "$files" >/dev/null || { echo "FEHLER: Anhang-Archiv ist beschaedigt." >&2; exit 1; }

echo "== LibreDoc anhalten =="
$COMPOSE up -d db redis >/dev/null
$COMPOSE stop libredoc >/dev/null 2>&1 || true
for i in $(seq 1 30); do $COMPOSE exec -T db pg_isready -U libredoc -d postgres >/dev/null 2>&1 && break; sleep 2; done

echo "== Datenbank ersetzen =="
$COMPOSE exec -T db psql -U libredoc -d postgres -v ON_ERROR_STOP=1 -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='libredoc' AND pid <> pg_backend_pid();" >/dev/null
$COMPOSE exec -T db psql -U libredoc -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS libredoc;" -c "CREATE DATABASE libredoc OWNER libredoc;" >/dev/null
$COMPOSE exec -T db pg_restore -U libredoc -d libredoc --no-owner --exit-on-error < "$dump"

echo "== Anhaenge ersetzen =="
$COMPOSE run --rm --no-deps -T --entrypoint sh libredoc -c 'find /app/data/storage -mindepth 1 -delete && tar -xzf - -C /app/data/storage' < "$files"

echo "== LibreDoc starten =="
$COMPOSE up -d libredoc >/dev/null
ok=0
for i in $(seq 1 45); do
  if $COMPOSE exec -T libredoc curl -fsS http://localhost:3000/api/health >/dev/null 2>&1; then ok=1; break; fi
  sleep 4
done
[ "$ok" = 1 ] || { echo "FEHLER: LibreDoc wurde nach der Wiederherstellung nicht gesund. Protokoll: $COMPOSE logs libredoc" >&2; exit 1; }
echo "Fertig. Wiederhergestellt aus: $src"
echo "Hinweis: Mit einem anderen APP_SECRET als bei der Sicherung sind 2FA-Daten und gespeicherte Zugangsdaten (LDAP, SSO) unbrauchbar."
