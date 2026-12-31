# Changelog

## Unreleased

## 1.1.81

Please install this update soon if your instance can be reached from the internet.

### Security

- Live editing: a flaw in the package `ws` let anyone who can reach the server slow it down or use up its memory, even without signing in
- glob, minimatch and brace-expansion updated

## 1.1.80

This update closes several security gaps. Please install it soon.

### Security

- Public links: password and expiry date can no longer be bypassed, protected subpages stay hidden in the tree and search
- Invitations: viewing, resending or revoking one needs the right to assign its role
- LDAP and SSO: no way around a lock in the directory, no higher roles or access to other accounts through the settings, stricter checks of redirects and email addresses
- Sign-in and link passwords: the lock after failed attempts also holds for parallel requests and without Redis
- Permissions: withdrawn page access and ended sessions take effect at once, even in open pages
- Privacy: link previews and draw.io stay off until an administrator sets them up, deleting a person removes the name in more places, viewing the audit log is recorded
- Content security policy for all pages, axios, parse5, vite and further packages updated, stricter daily vulnerability check

### New

- LDAP assistant that guides through the setup and explains errors in plain words
- Toggle headings in the editor
- Mail server and AI service are set up in the settings, existing `.env` values keep working
- Simpler setup: `.env` needs only four values, the example Compose file isolates database and Redis
- `APP_SECRET` can be changed later
- Update check on the About page, only when you press the button
- The About page tells you when you are running an `edge` build
- Short guide in German and English, security policy and mapping to ISO 27001, BSI and GDPR

### Fixed

- LDAP: StartTLS works with an internal certificate authority
- SSO: an existing provider always shows up in the security settings
- Boards: fixed column width, tidier cards, an open card no longer overwrites newer changes or loses text
- Databases: no lost options when two people edit, changing a column type keeps numbers and dates, better CSV import
- Table view keeps its header above the rows, the calendar fits next to the sidebar, Escape in the label or person search no longer closes the card
- Formulas: correct rounding, today() and now() follow the time zone set with `TZ`
- AI: replacing a selection hits the right text, code in answers stays complete, short pages are sent only once, no more fixed example questions in the chat
- Public links work until the end of the last permitted day, Enter saves the link password
- German: missing translations added, stray quotation marks removed, buttons in the page history no longer cut off
- "Invite people" only shows for those who may manage members

## 1.1.27

- Updated the Docmost core to 0.98.2
