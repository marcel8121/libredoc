# Test: Docmost -> LibreDoc auf derselben Datenbank

Prüft, dass eine bestehende Docmost-Installation (freie Version) ohne Datenverlust auf LibreDoc umgestellt werden kann und dass der Weg zurück funktioniert.
Eigenes Compose-Projekt `libredocmig` (Docmost auf Port 3100, LibreDoc auf Port 3101), berührt den normalen Teststack nicht.

```bash
cd libredoc
# Voraussetzung: Image libredoc:dev ist gebaut (pnpm build + docker compose -f dev/docker-compose.libredoc.yml build libredoc)
docker compose -f dev/migration-test/docker-compose.yml up -d db redis
docker compose -f dev/migration-test/docker-compose.yml --profile docmost up -d docmost      # echtes Docmost (DOCMOST_VERSION, Standard 0.98.1)
python3 dev/migration-test/migration_test.py seed                                              # Daten in Docmost anlegen
docker compose -f dev/migration-test/docker-compose.yml --profile docmost stop docmost
docker compose -f dev/migration-test/docker-compose.yml --profile libredoc up -d libredoc      # LibreDoc auf derselben Datenbank
python3 dev/migration-test/migration_test.py verify                                            # alles prüfen
# Rückweg:
docker compose -f dev/migration-test/docker-compose.yml --profile libredoc stop libredoc
docker compose -f dev/migration-test/docker-compose.yml --profile docmost up -d docmost
docker compose -f dev/migration-test/docker-compose.yml exec -T redis redis-cli flushall       # Docmost drosselt Anmeldungen (10/min)
python3 dev/migration-test/migration_test.py rollback
# Aufräumen:
docker compose -f dev/migration-test/docker-compose.yml --profile docmost --profile libredoc down -v
```

Der Zustand (IDs, Zählungen) liegt in `/tmp/libredoc-migration-state.json`. `verify` ist wiederholbar, `seed` nur einmal pro frischer Datenbank.

## Ergebnis (Dezember 2026, Docmost 0.98.1 -> LibreDoc)

- Umstellung ohne Datenverlust: Personen, Seiten, Bereiche, Kommentare, Freigaben, Gruppen, Anhänge unverändert.
- LibreDoc führt keine Docmost-Migrationen aus ("No pending database migrations") und legt nur seine eigenen Tabellen an (`libredoc_*`).
- Anmeldung mit den alten Passwörtern; Rollen owner/admin/member bleiben, LibreDoc-Rechte werden daraus abgeleitet.
- Alte Anhänge aus dem Speicher sind abrufbar, alte öffentliche Links funktionieren, Suche und Seitenverlauf funktionieren.
- Die alte Docmost-Sitzung (Cookie) gilt weiter, **wenn `APP_SECRET` gleich bleibt**.
- Neue Funktionen (Rollen, 2FA, Gastlink-Schutz, Word-Export, Audit-Log) laufen auf den Altdaten.
- **Rückweg:** Docmost 0.98.1 startet wieder auf der von LibreDoc benutzten Datenbank und liest alles weiter (die `libredoc_*`-Tabellen stören nicht).
  Was in LibreDoc neu entstand (Rollen, Gastlink-Passwörter), kennt Docmost nicht.
- **Zu neue Datenbank:** Hat die Datenbank Docmost-Migrationen, die LibreDoc nicht kennt (Docmost neuer als v0.98.1), bricht LibreDoc beim Start ab:
  `corrupted migrations: previously executed migration ... is missing`. Es wird nichts verändert. Lösung: erst LibreDoc auf den neuen Docmost-Stand heben, oder Docmost nicht über v0.98.1 hinaus aktualisieren.

Nicht getestet: Daten aus den Enterprise-Funktionen von Docmost (2FA, SSO, API-Schlüssel mit Docmost-Lizenz): Deren Geheimnisse sind anders verschlüsselt; 2FA müsste neu eingerichtet und SSO-Secrets neu eingegeben werden.
