# Anmeldung

Alles unter **Einstellungen → Sicherheit & SSO**.

## LDAP / Active Directory
**LDAP hinzufügen** öffnet einen Assistenten. Halten Sie bereit:
- den vollständigen Namen des Verzeichnisservers (nicht die IP-Adresse)
- ein Dienstkonto nur mit Leserechten, bei Active Directory als `name@domäne`
- das CA-Zertifikat (Base-64), falls der Server ein internes Zertifikat nutzt

Möglich sind LDAPS (Port 636, empfohlen) und StartTLS (Port 389). Unverschlüsselt geht nicht.

**Gruppen:** Im Verzeichnis Gruppen mit gleichem Anfang anlegen, z. B. `LibreDoc-Recht`. „Fehlende Gruppen in LibreDoc anlegen“ mit dem Präfix `LibreDoc-` einschalten und der Gruppe ihre Bereiche geben.
**Zugang begrenzen:** „Nur Mitglieder dieser Verzeichnisgruppe dürfen sich anmelden“.

| Meldung | Ursache |
|---|---|
| Der Server hat die verschlüsselte Verbindung beendet | Auf dem Domänencontroller fehlt ein Zertifikat für LDAPS |
| Unbekannte Zertifizierungsstelle | CA-Zertifikat im Schritt „Verbindung“ einfügen |
| Zertifikat für einen anderen Namen | Den Servernamen aus dem Zertifikat verwenden |

## OpenID Connect (Authelia, Authentik, Keycloak, Zitadel)
1. **Anbieter hinzufügen:** Aussteller-URL, Client-ID und Client-Geheimnis eintragen, speichern.
2. Die angezeigte Weiterleitungs-URL beim Anbieter eintragen (vertraulicher Client, Authorization Code).
3. Mit dem eigenen Konto testen.

| Option | Bedeutung |
|---|---|
| Registrierung erlauben | Neue Personen bekommen ein Konto. Nur mit Pflichtgruppe empfohlen. |
| Zusätzliche Scopes, Gruppen-Claim | Meist `groups`, bei Zitadel `urn:zitadel:iam:org:project:roles` |
| SSO erzwingen | Schaltet die Passwort-Anmeldung für alle ab, auch für Sie. Vorher testen. |

## Zwei-Faktor-Anmeldung
- Jede Person richtet sie im eigenen Profil ein. **Zwei-Faktor-Authentifizierung erzwingen** gilt ab der nächsten Anmeldung.
- Handy verloren: unter **Mitglieder** zurücksetzen.

## Kontosperre und Sitzungen
- 10 falsche Passwörter sperren ein Konto 15 Minuten. Entsperren unter **Anmeldeschutz**.
- Abmeldung nach 8 Stunden ohne Nutzung, spätestens nach 14 Tagen.
- Gerät verloren: **Mitglieder → Alle Sitzungen beenden**. Person ausgeschieden: Konto deaktivieren.
