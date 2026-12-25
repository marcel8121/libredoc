# Installation

Sie brauchen Docker mit Compose, etwa 2 GB RAM und einen Reverse-Proxy mit HTTPS (z. B. Traefik, Caddy, nginx).

## Einrichten
1. `docker-compose.example.yml` als `docker-compose.yml` und `.env.example` als `.env` ablegen.
2. Die vier Werte in der `.env` eintragen, dann:
   ```bash
   chmod 600 .env
   mkdir -p data/storage && sudo chown 1000:1000 data/storage
   docker compose up -d
   ```
3. Den Proxy auf `127.0.0.1:3000` zeigen lassen, WebSockets erlauben.
4. Adresse öffnen und das erste Konto anlegen. Es wird Besitzer.

Läuft der Proxy selbst in Docker, geben Sie ihm und LibreDoc ein gemeinsames Netz und entfernen `ports`.

## Pflichtwerte in der `.env`

| Name | Bedeutung |
|---|---|
| `APP_URL` | Adresse genau wie im Browser, z. B. `https://docs.example.org` |
| `APP_SECRET` | Schlüssel für Sitzungen und gespeicherte Zugangsdaten. Getrennt von Sicherungen aufbewahren. |
| `DB_PASSWORD`, `REDIS_PASSWORD` | Nur Buchstaben und Ziffern |

## Weitere Werte (nur bei Bedarf)

| Name | Standard | Bedeutung |
|---|---|---|
| `ALLOWED_PRIVATE_NETWORKS` | leer | Interne Netze, die LibreDoc ansprechen darf, z. B. `10.20.0.5/32` für einen KI-Server |
| `NODE_EXTRA_CA_CERTS` | leer | Pfad im Container zu einer eigenen CA, für OpenID Connect und E-Mail |
| `TZ` | `UTC` | Zeitzone für `today()` und `now()` in Formeln, z. B. `Europe/Berlin` |
| `DRAWIO_URL` | aus | Eigener draw.io-Server |
| `DISABLE_LINK_PREVIEWS` | `true` | `false`: Der Server ruft verlinkte Seiten für Vorschauen ab |
| `FILE_UPLOAD_SIZE_LIMIT` | `50mb` | Größte Datei |
| `LOGIN_LOCK_ATTEMPTS` / `LOGIN_LOCK_MINUTES` | `10` / `15` | Kontosperre nach falschen Passwörtern, `0` = aus |
| `LOGIN_IP_LIMIT` | `60` | Anmeldeversuche pro Minute und IP-Adresse |
| `JWT_TOKEN_EXPIRES_IN` | `14d` | Längste Dauer einer Sitzung |
| `SESSION_IDLE_TIMEOUT_MINUTES` | `480` | Abmeldung bei Nichtbenutzung, mindestens 30, `0` = aus |
| `SHARE_MAX_EXPIRY_DAYS` | `0` | Längste Laufzeit öffentlicher Links in Tagen, `0` = keine Grenze |
| `APP_SECRET_PREVIOUS` | leer | Nur beim Wechsel von `APP_SECRET` |

## Aktualisieren
Erst sichern, dann `docker compose pull && docker compose up -d`.
Im Betrieb eine feste Version statt `latest` eintragen. `edge` ist nur zum Testen.

## Sichern und wiederherstellen
```bash
scripts/backup.sh
```
```bash
scripts/restore.sh backups/<ordner>
```
- Gesichert werden Datenbank und Dateien, **nicht** die `.env`.
- Verschlüsselt: `BACKUP_PASSPHRASE_FILE=/pfad/passphrase scripts/backup.sh`
- Wiederherstellen ersetzt alle Daten und braucht dasselbe `APP_SECRET`.

## `APP_SECRET` wechseln
1. Sichern.
2. Alten Wert als `APP_SECRET_PREVIOUS`, neuen als `APP_SECRET` eintragen, `docker compose up -d`.
3. Im Log die Umstellung prüfen, dann `APP_SECRET_PREVIOUS` entfernen.

Danach melden sich alle neu an und erstellen ihre 2FA-Backup-Codes neu.

## Von Docmost umziehen
Sichern, Docmost stoppen und LibreDoc mit derselben Datenbank, demselben Speicher und demselben `APP_SECRET` starten.
Docmost darf nicht neuer sein als der Docmost-Kern von LibreDoc (siehe **Über LibreDoc**).

## Probleme

| Problem | Lösung |
|---|---|
| Uploads schlagen fehl | `sudo chown -R 1000:1000 data/storage` |
| Bearbeiten geht nicht | WebSockets am Proxy erlauben, `APP_URL` prüfen |
| Start bricht ab | `docker compose logs libredoc`, meist fehlt ein Wert in der `.env` |
