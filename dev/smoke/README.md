# Rauchtests gegen einen laufenden Stack

Diese Skripte sprechen die HTTP-API eines laufenden Teststacks an (`docker-compose.libredoc.yml`). Sie sind **keine** Unit-Tests
(die liegen neben dem Code als `*.spec.ts`), sondern pruefen das Zusammenspiel mit echter Datenbank, Redis und LDAP.

## LDAP (`ldap_smoke.py`)
```bash
dev/make-ldap-certs.sh
docker compose -f dev/docker-compose.libredoc.yml up -d libredoc
docker compose -f dev/docker-compose.libredoc.yml --profile test up -d ldap-test
sleep 25
docker compose -f dev/docker-compose.libredoc.yml cp dev/smoke/ldap-seed.ldif ldap-test:/tmp/seed.ldif
docker compose -f dev/docker-compose.libredoc.yml exec -T ldap-test ldapadd -x -D cn=admin,dc=example,dc=org -w admin-test-pw -f /tmp/seed.ldif
python3 dev/smoke/ldap_smoke.py
```
Voraussetzung: Besitzerkonto `admin@example.org` / `Testpasswort-123!` und der Testnutzer `h@example.org` (siehe Teststack).
Das Skript legt Verzeichnis, Gruppen und Nutzer an und raeumt am Ende auf.

## Karten (`base_card_smoke.py`)
```bash
python3 dev/smoke/base_card_smoke.py   # Kommentare, Checklisten (auch gleichzeitig), Anhaenge (Rechte, Limits, Aufraeumen), API-Schluessel, Audit ohne Inhalt
```
Voraussetzung wie bei `base_smoke.py`. Legt einen Bereich und Testkonten an (und raeumt auf); der Test mit der Datei ueber 50 MB braucht kurz Speicher.

## KI-Chat (`ai_chat_smoke.py`)
```bash
docker compose -f dev/docker-compose.libredoc.yml --profile test up -d ai-test
python3 dev/smoke/ai_chat_smoke.py   # Schalter, Rechte, Quellen nur aus lesbaren Seiten, fremde Gespraeche, Abbruch, Audit ohne Inhalt, Drosselung, Loeschen
```
Voraussetzung wie bei `ai_smoke.py`. Das Skript legt einen Bereich, Seiten und ein Mitglied an und raeumt auf.

## Auskunftsbericht (`subject_report_smoke.py`)
```bash
python3 dev/smoke/subject_report_smoke.py   # Rechte, Rang, Geloeschte, Inhalt ohne Zugangsdaten und Titel, Header, API-Schluessel, Audit, Drosselung
```
Voraussetzung: Besitzer und `h@example.org` (Rolle Helper mit Recht `members`). Das Skript legt zwei Testkonten an und raeumt auf.

## Base duplizieren (`base_duplicate_smoke.py`)
```bash
python3 dev/smoke/base_duplicate_smoke.py   # Kopie im selben/anderen Bereich, eingebettete Base, Rechte, keine Gastlinks
```

## Erstinstallation im Browser (`fresh-install-check.mjs`)
Prueft mit einem frischen Stack **ohne Konto**, dass die Einrichtungsseite erscheint und keine Anfragenschleife entsteht (Fehler vom Dezember 2026: leere Seite, ca. 1500 Anfragen in 9 Sekunden).
```bash
google-chrome --headless=new --no-sandbox --remote-debugging-port=9333 --user-data-dir=$(mktemp -d) about:blank &
docker run --rm --network host -v $PWD/dev/smoke:/w -w /w -e BASE=http://localhost:3999 node:26-slim node fresh-install-check.mjs
```
Chrome danach beenden (die Debug-Schnittstelle bietet `Browser.close`).

## Barrierefreiheit (`dev/a11y/axe-check.mjs`)
BITV-/WCAG-Basischeck mit axe-core und Tastaturtest auf einem **frischen** Stack (der Test legt das Konto an). Bericht: `docs/custom/bitv.md`.
```bash
mkdir -p /tmp/axe && (cd /tmp/axe && docker run --rm -v $PWD:/w -w /w node:26-slim sh -c "npm init -y >/dev/null && npm i axe-core@4")
google-chrome --headless=new --no-sandbox --remote-debugging-port=9333 --user-data-dir=$(mktemp -d) about:blank &
docker run --rm --network host -v $PWD/dev/a11y:/w -v /tmp/axe:/axe -w /w -e BASE=http://localhost:3997 -e AXE=/axe/node_modules/axe-core/axe.min.js node:26-slim node axe-check.mjs
```

## Haertung und Sicherung
`dev/hardening-audit.py` (siehe `docs/custom/hardening-audit.md`) und `dev/backup-restore-test.py` (Ende-zu-Ende-Test von `deploy/backup.sh` und `deploy/restore.sh`, siehe `deploy/README.md`).

## Formeln (`base_formula_smoke.py`)
```bash
python3 dev/smoke/base_formula_smoke.py   # Berechnung, Fehler, Zyklen, Rechte, Limits, Export, Kopie; startet libredoc einmal neu (Auffrischung)
```

## Neue Eigenschaftstypen (`base_types_smoke.py`)
```bash
python3 dev/smoke/base_types_smoke.py   # Langtext, E-Mail, Status, Person, Systemfelder, Zahlenformat, Typwechsel, Namen-Abfrage
```

## Base als CSV (`base_csv_smoke.py`)
```bash
python3 dev/smoke/base_csv_smoke.py   # Export/Import, Formel-Injektion, Rundlauf, Windows-1252, Export-Sperre, Rechte, Limits
```

## E-Mail-Versand (`mail_smoke.py`)
```bash
docker compose -f dev/docker-compose.libredoc.yml --profile test up -d mail-test
python3 dev/smoke/mail_smoke.py   # startet libredoc mehrmals mit anderer Mail-Konfiguration neu, am Ende ohne Mailserver
```
Der Mock `mock-smtp.mjs` nimmt Mails ohne TLS an und zeigt sie unter `http://localhost:9200/mails`. Geprueft: Status, Testmail, TLS-Pflicht, Vorlagen (LibreDoc statt Docmost), Drosselung.

## KI-Schreibassistent (`ai_smoke.py`)
```bash
docker compose -f dev/docker-compose.libredoc.yml --profile test up -d ai-test
python3 dev/smoke/ai_smoke.py     # startet libredoc mehrmals mit anderer KI-Konfiguration neu, am Ende ohne KI
```
Der Mock `mock-openai.mjs` simuliert einen OpenAI-kompatiblen Dienst (Fehler, Weiterleitung, endlose und sehr lange Antworten). Dauer einige Minuten.

```bash
docker compose -f dev/docker-compose.libredoc.yml --profile test up -d oidc-test
OIDC_ALLOW_INSECURE_HTTP=true docker compose -f dev/docker-compose.libredoc.yml up -d libredoc   # nur fuer Tests
python3 dev/smoke/sso_smoke.py default   # prueft, dass http-Aussteller standardmaessig verboten sind
python3 dev/smoke/sso_smoke.py           # voller Ablauf
```
Aussteller mit abschliessendem Schraegstrich (Authentik): `OIDC_TEST_ISSUER=http://oidc-test:9000/` fuer Mock und Skript setzen.

## Seitenrechte (`page_permission_smoke.py`)
```bash
docker compose -f dev/docker-compose.libredoc.yml up -d libredoc
python3 dev/smoke/page_permission_smoke.py
```
Legt vier Testnutzer (`*@pp.test`), einen Bereich `pptest` und eine Gruppe an und raeumt am Ende auf. Dauert etwa 20 s, weil der Kern Rechte 5 s zwischenspeichert.
Bricht ein Lauf ab, raeumt der naechste Lauf am Anfang auf.

## Härtung (`hardening_smoke.py`)
```bash
docker compose -f dev/docker-compose.libredoc.yml up -d libredoc
python3 dev/smoke/hardening_smoke.py
```
Legt einen API-Schlüssel mit Schreibrecht an und prüft, dass alle Verwaltungsendpunkte ihn mit 403 abweisen, eine Sitzung aber nicht. Der Schlüssel wird am Ende widerrufen.

## Einstellungen und Logo (`settings_smoke.py`)
```bash
docker compose -f dev/docker-compose.libredoc.yml up -d libredoc
python3 dev/smoke/settings_smoke.py
```
Prüft serverseitig Export-Sperre (Arbeitsbereich und Bereich), Kommentare für Leser, öffentliches Teilen sperren, Papierkorb-Frist und das Logo (Upload, öffentliche Daten, Rechte). Legt einen Bereich `settest` und eine Person `viewer@set.test` an und räumt auf.

## Word-Export (`export_smoke.py`)
```bash
python3 dev/smoke/export_smoke.py
```
Exportiert eine Seite mit Überschrift, Liste, Tabelle und zwei Bildern als DOCX und prüft Inhalt, Rechte (Leser, fremde Bilder), Export-Sperre (A8), API-Schlüssel und Audit. Legt die Bereiche `extest`, `exgeheim` und `reader@ex.test` an und räumt auf.

## Farbschemata (`theme_smoke.py`)
```bash
python3 dev/smoke/theme_smoke.py
```
Speichert alle Schemata und die Akzentfarbe am Konto und prüft, dass ungültige Werte (Injection-Versuche) abgelehnt werden.

## Ankündigungen (`announcement_smoke.py`)
```bash
python3 dev/smoke/announcement_smoke.py
```
Prüft Rechte, Zielgruppen, Zeitraum, Archiv, den öffentlichen Abruf (inkl. Drosselung), Arbeitsbereich-Trennung, Audit und API-Schlüssel. Löscht alle Ankündigungen des Teststacks und legt `plain@an.test` an (wird entfernt).

## Sitzungen (`session_smoke.py`)
```bash
python3 dev/smoke/session_smoke.py
```
Prüft Laufzeit, Leerlauf-Abmeldung (über `user_sessions.last_active_at`), dass der Banner-Abruf nicht zählt, "Alle Sitzungen beenden" (Rechte, Rang, Audit) und die Abmeldung bei Deaktivierung.

## Löschung (`privacy_smoke.py`)
```bash
python3 dev/smoke/privacy_smoke.py
```
Legt Personen an (mit 2FA, Token, Sitzung, API-Schlüssel, Audit-Einträgen), deaktiviert und löscht sie und prüft, dass Zugangsdaten und technische Merkmale weg sind, das Audit-Log pseudonymisiert ist und Inhalte bleiben.

