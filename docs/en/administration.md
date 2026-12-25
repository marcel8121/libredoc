# Administration

## Roles
**Settings → Roles.** Owner, administrator and member are built in. Your own roles rank in between and get individual rights, e.g. to manage members, spaces or groups.

- Nobody can manage people of the same or a higher rank, or grant rights they do not have themselves.
- A **group role** gives these rights to all members of a group.
- Administrators only see the audit log once the owner grants the right.

## Public links
In the share dialogue of a page: expiry date and password. The protection also covers shared sub-pages.
Switch off completely: **Security & SSO → Disable public sharing**. This deletes existing links.

## Email
**Settings → Email delivery.** Without a mail server, “forgot password” and invitations do not arrive.
- STARTTLS (port 587) or TLS (port 465). Nothing is sent unencrypted.
- Then use **Send test e-mail to me**.
- Internal CA: `NODE_EXTRA_CA_CERTS`, see [Installation](installation.md).

## AI
**Settings → AI settings.** Off by default.
1. Service in your own network: add its address to `ALLOWED_PRIVATE_NETWORKS`, see [Installation](installation.md).
2. Enter an Ollama or OpenAI-compatible service, save, **Test connection**.
3. Turn on the writing assistant and the chat separately.

Only turn on “Text may leave this network” for external services, and clarify data protection first.
The assistant sends only the selected text. The chat sends the question and excerpts from pages the person may read.

## Announcements
A bar at the top, e.g. for maintenance, with start, end and audience.

## Audit log
Shows sign-ins, changes to rights and settings, shares and deletions. Retention: 365 days, adjustable.

## Members
In the menu next to each person: role, reset 2FA, end sessions, subject access report, deactivate, delete.
