# Datenschutz und Sicherheit

> **Ohne Gewähr.** LibreDoc ist ein privates Hobbyprojekt, das mit Unterstützung von KI entwickelt wurde. Diese Seite ist eine unverbindliche Hilfe, keine Rechts- oder Sicherheitsberatung. Nutzung auf eigene Gefahr, siehe [Haftungsausschluss](README.md#haftungsausschluss).

## Ausgehende Verbindungen
Keine Telemetrie. Verbindungen nach außen entstehen nur hier:

| Anlass | Ziel | Standard |
|---|---|---|
| „Nach Updates suchen“ | GitHub | nur beim Klick |
| E-Mail, LDAP, OpenID Connect, KI, draw.io | Ihre eingetragenen Server | aus |
| Link-Vorschauen | verlinkte Seiten | aus |
| Eingebettete Inhalte, z. B. Videos | deren Anbieter, vom Browser der lesenden Person | nur wenn jemand sie einfügt |

## Gespeicherte personenbezogene Daten

| Daten | Ende |
|---|---|
| Name, E-Mail, Rolle, Gruppen, Passwort (nur als Hash), 2FA, API-Schlüssel | Löschung des Kontos |
| Sitzungen mit IP-Adresse und Browser | 7 Tage nach Ablauf |
| Seiten, Kommentare, Anhänge | bleiben, sie gehören der Organisation |
| Audit-Protokoll mit IP-Adresse und Browser | 365 Tage, einstellbar |
| KI-Gespräche | jederzeit durch die Person, spätestens mit dem Konto |

## Deaktivieren, löschen, Auskunft
- **Deaktivieren:** keine Anmeldung mehr, umkehrbar.
- **Löschen:** entfernt Name, E-Mail, Zugangsdaten und Sitzungen sowie IP-Adresse und Browser im Protokoll. Nicht umkehrbar.
- Namen im Text von Seiten und in alten Sicherungen bleiben.
- **Auskunft nach Art. 15 DSGVO:** Mitglieder → Auskunftsbericht.

## Checkliste für den Betrieb
Die Liste ist ein Startpunkt und **nicht vollständig**. Wer sie abhakt, erfüllt damit nicht automatisch ISO 27001, BSI-Vorgaben oder DSGVO. Prüfung und Freigabe liegen bei Ihrer Organisation, bei Behörden zusammen mit Datenschutz- und Informationssicherheitsbeauftragten.

- [ ] Software selbst getestet und intern freigegeben
- [ ] Nur über HTTPS erreichbar, feste Version statt `latest`
- [ ] 2FA erzwungen oder Anmeldung über das Verzeichnis, Zugang auf eine Gruppe begrenzt
- [ ] Öffentliche Links abgeschaltet oder mit Ablauf und Passwort
- [ ] Tägliche, verschlüsselte Sicherung auf einem anderen Rechner, Wiederherstellung geübt
- [ ] `APP_SECRET` getrennt aufbewahrt
- [ ] Aufbewahrung von Protokoll und Papierkorb festgelegt
- [ ] KI nur im eigenen Netz oder mit Vertrag zur Auftragsverarbeitung
