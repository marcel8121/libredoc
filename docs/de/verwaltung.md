# Verwaltung

## Rollen
**Einstellungen → Rollen.** Eingebaut sind Besitzer, Administrator und Mitglied. Eigene Rollen stehen dazwischen und bekommen einzelne Rechte, z. B. Mitglieder, Bereiche oder Gruppen verwalten.

- Niemand kann Personen mit gleichem oder höherem Rang verwalten oder Rechte vergeben, die er selbst nicht hat.
- Eine **Gruppenrolle** gibt allen Mitgliedern einer Gruppe diese Rechte.
- Administratoren sehen das Audit-Protokoll erst, wenn der Besitzer das Recht vergibt.

## Öffentliche Links
Im Freigabe-Dialog einer Seite: Ablaufdatum und Passwort. Der Schutz gilt auch für mitgeteilte Unterseiten.
Ganz abschalten: **Sicherheit & SSO → Öffentliches Teilen deaktivieren**. Vorhandene Links werden dabei gelöscht.

## E-Mail
**Einstellungen → E-Mail-Versand.** Ohne Mailserver kommen „Passwort vergessen“ und Einladungen nicht an.
- STARTTLS (Port 587) oder TLS (Port 465). Unverschlüsselt wird nicht gesendet.
- Danach **Testmail an mich senden**.
- Interne CA: `NODE_EXTRA_CA_CERTS`, siehe [Installation](installation.md).

## KI
**Einstellungen → KI-Einstellungen.** Standardmäßig aus.
1. Dienst im eigenen Netz: Adresse in `ALLOWED_PRIVATE_NETWORKS` eintragen, siehe [Installation](installation.md).
2. Ollama oder OpenAI-kompatiblen Dienst eintragen, speichern, **Verbindung testen**.
3. Schreibassistent und Chat getrennt einschalten.

„Text darf dieses Netz verlassen“ nur für externe Dienste einschalten und vorher den Datenschutz klären.
Der Assistent sendet nur den markierten Text. Der Chat sendet die Frage und Auszüge aus Seiten, die die Person lesen darf.

## Ankündigungen
Leiste am oberen Rand, z. B. für Wartung, mit Beginn, Ende und Zielgruppe.

## Audit-Protokoll
Zeigt Anmeldungen, Änderungen an Rechten und Einstellungen, Freigaben und Löschungen. Aufbewahrung: 365 Tage, einstellbar.

## Mitglieder
Im Menü neben jeder Person: Rolle, 2FA zurücksetzen, Sitzungen beenden, Auskunftsbericht, deaktivieren, löschen.
