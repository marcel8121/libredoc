# Smoke tests against a running stack

These scripts call the HTTP API of a running test stack (`docker-compose.libredoc.yml`). They are **not** unit tests
(those sit next to the code as `*.spec.ts`); they check the interplay with a real database, Redis and LDAP.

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
Prerequisite: owner account `admin@example.org` / `Testpasswort-123!` and the test user `h@example.org` (see the test stack).
The script creates directory entries, groups and users and cleans up at the end.

## Cards (`base_card_smoke.py`)
```bash
python3 dev/smoke/base_card_smoke.py   # comments, checklists (also concurrent), attachments (rights, limits, clean-up), API keys, audit without content
```
Same prerequisites as `base_smoke.py`. Creates a space and test accounts (and cleans up); the test with the file over 50 MB needs memory for a moment.

## AI chat (`ai_chat_smoke.py`)
```bash
docker compose -f dev/docker-compose.libredoc.yml --profile test up -d ai-test
python3 dev/smoke/ai_chat_smoke.py   # switch, rights, sources only from readable pages, other people's conversations, abort, audit without content, throttling, deletion
```
Same prerequisites as `ai_smoke.py`. The script creates a space, pages and a member and cleans up.

## Subject report (`subject_report_smoke.py`)
```bash
python3 dev/smoke/subject_report_smoke.py   # rights, rank, deleted accounts, content without credentials and titles, headers, API keys, audit, throttling
```
Prerequisite: owner and `h@example.org` (role Helper with the `members` permission). The script creates two test accounts and cleans up.

## Duplicate a base (`base_duplicate_smoke.py`)
```bash
python3 dev/smoke/base_duplicate_smoke.py   # copy in the same or another space, embedded base, rights, no guest links
```

## First install in the browser (`fresh-install-check.mjs`)
Checks with a fresh stack **without an account** that the setup page appears and no request loop occurs (bug from December 2026: blank page, about 1500 requests in 9 seconds).
```bash
google-chrome --headless=new --no-sandbox --remote-debugging-port=9333 --user-data-dir=$(mktemp -d) about:blank &
docker run --rm --network host -v $PWD/dev/smoke:/w -w /w -e BASE=http://localhost:3999 node:26-slim node fresh-install-check.mjs
```
Stop Chrome afterwards (the debug interface offers `Browser.close`).

## Accessibility (`dev/a11y/axe-check.mjs`)
Basic BITV/WCAG check with axe-core and a keyboard test on a **fresh** stack (the test creates the account).
```bash
mkdir -p /tmp/axe && (cd /tmp/axe && docker run --rm -v $PWD:/w -w /w node:26-slim sh -c "npm init -y >/dev/null && npm i axe-core@4")
google-chrome --headless=new --no-sandbox --remote-debugging-port=9333 --user-data-dir=$(mktemp -d) about:blank &
docker run --rm --network host -v $PWD/dev/a11y:/w -v /tmp/axe:/axe -w /w -e BASE=http://localhost:3997 -e AXE=/axe/node_modules/axe-core/axe.min.js node:26-slim node axe-check.mjs
```

## Hardening and backup
`dev/hardening-audit.py` and `dev/backup-restore-test.py` (end-to-end test of `scripts/backup.sh` and `scripts/restore.sh`).

## Formulas (`base_formula_smoke.py`)
```bash
python3 dev/smoke/base_formula_smoke.py   # calculation, errors, cycles, rights, limits, export, copy; restarts libredoc once (refresh)
```

## New property types (`base_types_smoke.py`)
```bash
python3 dev/smoke/base_types_smoke.py   # long text, email, status, person, system fields, number format, type change, name lookup
```

## Base as CSV (`base_csv_smoke.py`)
```bash
python3 dev/smoke/base_csv_smoke.py   # export/import, formula injection, round trip, Windows-1252, export lock, rights, limits
```

## Mail delivery (`mail_smoke.py`)
```bash
docker compose -f dev/docker-compose.libredoc.yml --profile test up -d mail-test
python3 dev/smoke/mail_smoke.py   # restarts libredoc several times with a different mail configuration, ends without a mail server
```
The mock `mock-smtp.mjs` accepts mails without TLS and shows them at `http://localhost:9200/mails`. Checked: status, test mail, TLS requirement, templates (LibreDoc instead of Docmost), throttling.

## AI writing assistant (`ai_smoke.py`)
```bash
docker compose -f dev/docker-compose.libredoc.yml --profile test up -d ai-test
python3 dev/smoke/ai_smoke.py     # restarts libredoc several times with a different AI configuration, ends without AI
```
The mock `mock-openai.mjs` simulates an OpenAI-compatible service (errors, forwarding, endless and very long answers). Takes a few minutes.

```bash
docker compose -f dev/docker-compose.libredoc.yml --profile test up -d oidc-test
OIDC_ALLOW_INSECURE_HTTP=true docker compose -f dev/docker-compose.libredoc.yml up -d libredoc   # tests only
python3 dev/smoke/sso_smoke.py default   # checks that http issuers are forbidden by default
python3 dev/smoke/sso_smoke.py           # full run
```
For an issuer with a trailing slash (Authentik), set `OIDC_TEST_ISSUER=http://oidc-test:9000/` for the mock and the script.

## Page permissions (`page_permission_smoke.py`)
```bash
docker compose -f dev/docker-compose.libredoc.yml up -d libredoc
python3 dev/smoke/page_permission_smoke.py
```
Creates four test users (`*@pp.test`), a space `pptest` and a group and cleans up at the end. Takes about 20 s, because the core caches rights for 5 s.
If a run is aborted, the next run cleans up at the start.

## Hardening (`hardening_smoke.py`)
```bash
docker compose -f dev/docker-compose.libredoc.yml up -d libredoc
python3 dev/smoke/hardening_smoke.py
```
Creates an API key with write rights and checks that all admin endpoints reject it with 403, but a session is not rejected. The key is revoked at the end.

## Settings and logo (`settings_smoke.py`)
```bash
docker compose -f dev/docker-compose.libredoc.yml up -d libredoc
python3 dev/smoke/settings_smoke.py
```
Checks server-side the export lock (workspace and space), comments for readers, blocking public sharing, trash retention and the logo (upload, public data, rights). Creates a space `settest` and a person `viewer@set.test` and cleans up.

## Word export (`export_smoke.py`)
```bash
python3 dev/smoke/export_smoke.py
```
Exports a page with a heading, list, table and two images as DOCX and checks content, rights (reader, foreign images), export lock (A8), API keys and audit. Creates the spaces `extest`, `exgeheim` and `reader@ex.test` and cleans up.

## Colour schemes (`theme_smoke.py`)
```bash
python3 dev/smoke/theme_smoke.py
```
Saves all schemes and the accent colour on the account and checks that invalid values (injection attempts) are rejected.

## Announcements (`announcement_smoke.py`)
```bash
python3 dev/smoke/announcement_smoke.py
```
Checks rights, audiences, time window, archive, public retrieval (incl. throttling), separation between workspaces, audit and API keys. Deletes all announcements of the test stack and creates `plain@an.test` (which is removed again).

## Sessions (`session_smoke.py`)
```bash
python3 dev/smoke/session_smoke.py
```
Checks runtime, idle sign-out (via `user_sessions.last_active_at`), that fetching the banner does not count as activity, "end all sessions" (rights, rank, audit) and sign-out on deactivation.

## Deletion (`privacy_smoke.py`)
```bash
python3 dev/smoke/privacy_smoke.py
```
Creates people (with 2FA, tokens, sessions, API keys, audit entries), deactivates and deletes them, and checks that credentials and technical markers are gone, the audit log is pseudonymised and content remains.
