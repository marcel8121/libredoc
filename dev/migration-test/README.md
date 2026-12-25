# Test: Docmost -> LibreDoc on the same database

Checks that an existing Docmost installation (free edition) can be switched to LibreDoc without data loss, and that the way back works.
Own Compose project `libredocmig` (Docmost on port 3100, LibreDoc on port 3101); the normal test stack is not touched.

```bash
cd libredoc
# Prerequisite: image libredoc:dev is built (pnpm build + docker compose -f dev/docker-compose.libredoc.yml build libredoc)
docker compose -f dev/migration-test/docker-compose.yml up -d db redis
docker compose -f dev/migration-test/docker-compose.yml --profile docmost up -d docmost      # real Docmost (DOCMOST_VERSION, default 0.98.1)
python3 dev/migration-test/migration_test.py seed                                              # create data in Docmost
docker compose -f dev/migration-test/docker-compose.yml --profile docmost stop docmost
docker compose -f dev/migration-test/docker-compose.yml --profile libredoc up -d libredoc      # LibreDoc on the same database
python3 dev/migration-test/migration_test.py verify                                            # check everything
# Way back:
docker compose -f dev/migration-test/docker-compose.yml --profile libredoc stop libredoc
docker compose -f dev/migration-test/docker-compose.yml --profile docmost up -d docmost
docker compose -f dev/migration-test/docker-compose.yml exec -T redis redis-cli flushall       # Docmost throttles sign-ins (10/min)
python3 dev/migration-test/migration_test.py rollback
# Clean up:
docker compose -f dev/migration-test/docker-compose.yml --profile docmost --profile libredoc down -v
```

The state (IDs, counts) is kept in `/tmp/libredoc-migration-state.json`. `verify` can be repeated; `seed` only once per fresh database.

## Result (December 2026, Docmost 0.98.1 -> LibreDoc)

- Switch without data loss: people, pages, spaces, comments, shares, groups and attachments unchanged.
- LibreDoc runs no Docmost migrations ("No pending database migrations") and only creates its own tables (`libredoc_*`).
- Sign-in with the old passwords; roles owner/admin/member stay, LibreDoc permissions are derived from them.
- Old attachments from storage are retrievable, old public links work, search and page history work.
- The old Docmost session (cookie) stays valid **if `APP_SECRET` stays the same**.
- New features (roles, 2FA, guest link protection, Word export, audit log) work on the old data.
- **Way back:** Docmost 0.98.1 starts again on the database used by LibreDoc and reads everything (the `libredoc_*` tables do not interfere).
  Docmost does not know what was newly created in LibreDoc (roles, guest link passwords).
- **Database too new:** if the database has Docmost migrations that LibreDoc does not know (Docmost newer than v0.98.1), LibreDoc aborts on start:
  `corrupted migrations: previously executed migration ... is missing`. Nothing is changed. Solution: first bring LibreDoc up to the newer Docmost state, or do not update Docmost beyond v0.98.1.

Not tested: data from Docmost's enterprise features (2FA, SSO, API keys under a Docmost licence). Their secrets are encrypted differently; 2FA would have to be set up again and SSO secrets entered again.
