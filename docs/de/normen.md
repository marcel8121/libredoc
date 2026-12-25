# Zuordnung zu ISO 27001, BSI und DSGVO

> **Ohne Gewähr und kein Nachweis.** LibreDoc ist ein privates Hobbyprojekt, das mit Unterstützung von KI entwickelt wurde, auch diese Zuordnung. Es ist nicht zertifiziert und nicht unabhängig geprüft. Lassen Sie die Tabelle vor jeder Verwendung fachlich prüfen. Nutzung auf eigene Gefahr, siehe [Haftungsausschluss](README.md#haftungsausschluss).

Grundlage: ISO/IEC 27001:2022 Anhang A und IT-Grundschutz-Kompendium Edition 2023. Das BSI löst das Kompendium schrittweise durch Grundschutz++ ab.

| Thema | LibreDoc bietet | Sie müssen | ISO 27001 | BSI | DSGVO |
|---|---|---|---|---|---|
| Zugriffsrechte | Rollen, Bereiche, Seitenrechte, Gruppen aus dem Verzeichnis | Rechtekonzept festlegen, regelmäßig prüfen | 5.15, 5.18, 8.2, 8.3 | ORP.4 | Art. 25, 32 |
| Konten | LDAP / Active Directory, OpenID Connect, Konten deaktivieren, Sitzungen beenden | Ein- und Austritte zeitnah umsetzen | 5.16 | ORP.4 | Art. 32 |
| Anmeldung | 2FA (auch verpflichtend), Passwortregeln, Kontosperre, Abmeldung bei Nichtbenutzung | 2FA erzwingen, Regeln festlegen | 5.17, 8.5 | ORP.4 | Art. 32 |
| Protokollierung | Audit-Protokoll mit einstellbarer Aufbewahrung | Auswerten, Aufbewahrung begründen | 8.15 | OPS.1.1.5 | Art. 5, 32 |
| Verschlüsselung | LDAP nur verschlüsselt, E-Mail aus der Oberfläche nur verschlüsselt, Zugangsdaten verschlüsselt gespeichert | HTTPS am Proxy, Festplatten verschlüsseln | 8.24 | CON.1 | Art. 32 |
| Löschen | Konten löschen, Papierkorb und Protokoll mit Frist | Löschkonzept, Sicherungen einbeziehen | 8.10 | CON.6 | Art. 5, 17 |
| Auskunft | Auskunftsbericht je Person | Anfragen prüfen und beantworten | 5.34 | CON.2 | Art. 15 |
| Datensparsamkeit | Keine Telemetrie, externe Dienste ab Werk aus | Verzeichnis der Verarbeitungen, Verträge | 5.34 | CON.2 | Art. 25, 28, 30 |
| Datensicherung | Skripte zum Sichern und Wiederherstellen, optional verschlüsselt | Täglich ausführen, getrennt lagern, Rückspielen üben | 8.13 | CON.3 | Art. 32 |
| Schwachstellen | Prüfung jedes Images, Stückliste (SBOM) je Release, Update-Prüfung | Updates zeitnah einspielen | 8.8 | OPS.1.1.3 | Art. 32 |
| Webanwendung und Container | Content Security Policy, Betrieb ohne root, internes Netz für Datenbank und Redis | Server und Proxy absichern | 8.9, 8.20 | APP.3.1, SYS.1.6 | Art. 32 |

## Was fehlt
- **Verschlüsselung der Inhalte:** Seiten und Anhänge liegen unverschlüsselt auf dem Server. Festplatte verschlüsseln.
- **Virenprüfung** hochgeladener Dateien.
- **Weiterleitung des Protokolls an ein SIEM.** Wer die Datenbank verwaltet, könnte das Protokoll ändern.
- **Unabhängiger Sicherheitstest.**

**C5** richtet sich an Cloud-Anbieter. Betreibt ein Dienstleister LibreDoc für Sie, fragen Sie dort nach dem Testat.
