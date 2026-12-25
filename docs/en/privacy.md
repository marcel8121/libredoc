# Privacy and security

> **No warranty.** LibreDoc is a private hobby project developed with the help of AI. This page is non-binding help, not legal or security advice. Use at your own risk, see the [disclaimer](README.md#disclaimer).

## Outgoing connections
No telemetry. Outgoing connections only happen here:

| Reason | Destination | Default |
|---|---|---|
| “Check for updates” | GitHub | only on click |
| Email, LDAP, OpenID Connect, AI, draw.io | the servers you have entered | off |
| Link previews | linked pages | off |
| Embedded content, e.g. videos | its provider, from the reader's browser | only if someone adds it |

## Stored personal data

| Data | Ends |
|---|---|
| Name, email, role, groups, password (hash only), 2FA, API keys | when the account is deleted |
| Sessions with IP address and browser | 7 days after expiry |
| Pages, comments, attachments | kept, they belong to the organisation |
| Audit log with IP address and browser | 365 days, adjustable |
| AI conversations | any time by the person, with the account at the latest |

## Deactivate, delete, access requests
- **Deactivate:** no more sign-in, reversible.
- **Delete:** removes name, email, credentials and sessions, and the IP address and browser in the audit log. Not reversible.
- Names in the text of pages and in old backups remain.
- **Access request under Art. 15 GDPR:** Members → Subject access report.

## Checklist for operation
This list is a starting point and **not complete**. Ticking it off does not make you compliant with ISO 27001, BSI requirements or the GDPR. Review and approval are up to your organisation, in public authorities together with the data protection and information security officers.

- [ ] Software tested and approved internally
- [ ] Reachable over HTTPS only, exact version instead of `latest`
- [ ] 2FA enforced or sign-in through the directory, access limited to a group
- [ ] Public links switched off or with expiry date and password
- [ ] Daily encrypted backup on another machine, restore practised
- [ ] `APP_SECRET` kept separately
- [ ] Retention of audit log and trash defined
- [ ] AI only in your own network or with a data processing agreement
