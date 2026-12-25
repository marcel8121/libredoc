# Mapping to ISO 27001, BSI and GDPR

> **No warranty and no proof of compliance.** LibreDoc is a private hobby project developed with the help of AI, including this mapping. It is neither certified nor independently audited. Have the table reviewed by an expert before using it. Use at your own risk, see the [disclaimer](README.md#disclaimer).

Based on ISO/IEC 27001:2022 Annex A and the German IT-Grundschutz Compendium, edition 2023. The BSI is gradually replacing the compendium with Grundschutz++.

| Topic | LibreDoc provides | You have to | ISO 27001 | BSI | GDPR |
|---|---|---|---|---|---|
| Access rights | Roles, spaces, page permissions, groups from the directory | Define who may see what, review regularly | 5.15, 5.18, 8.2, 8.3 | ORP.4 | Art. 25, 32 |
| Accounts | LDAP / Active Directory, OpenID Connect, deactivate accounts, end sessions | Handle joiners and leavers promptly | 5.16 | ORP.4 | Art. 32 |
| Sign-in | 2FA (can be enforced), password rules, account lock, sign-out when idle | Enforce 2FA, define the rules | 5.17, 8.5 | ORP.4 | Art. 32 |
| Logging | Audit log with adjustable retention | Evaluate it, justify the retention | 8.15 | OPS.1.1.5 | Art. 5, 32 |
| Encryption | LDAP only encrypted, email set up in the browser only encrypted, credentials stored encrypted | HTTPS on the proxy, encrypt disks | 8.24 | CON.1 | Art. 32 |
| Deletion | Delete accounts, trash and audit log with retention periods | Deletion concept, include backups | 8.10 | CON.6 | Art. 5, 17 |
| Access requests | Subject access report per person | Check and answer requests | 5.34 | CON.2 | Art. 15 |
| Data minimisation | No telemetry, external services off by default | Records of processing, contracts | 5.34 | CON.2 | Art. 25, 28, 30 |
| Backup | Scripts for backup and restore, optionally encrypted | Run daily, store separately, practise restoring | 8.13 | CON.3 | Art. 32 |
| Vulnerabilities | Scan of every image, software bill of materials (SBOM) per release, update check | Install updates promptly | 8.8 | OPS.1.1.3 | Art. 32 |
| Web application and container | Content security policy, runs without root, internal network for database and Redis | Secure server and proxy | 8.9, 8.20 | APP.3.1, SYS.1.6 | Art. 32 |

## What is missing
- **Encryption of content:** pages and attachments are stored unencrypted on the server. Encrypt the disk.
- **Virus scanning** of uploaded files.
- **Forwarding the audit log to a SIEM.** Whoever manages the database could change the log.
- **An independent security test.**

**C5** is aimed at cloud providers. If a service provider runs LibreDoc for you, ask them for the attestation.
