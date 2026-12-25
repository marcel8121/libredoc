# Maintaining LibreDoc

Everything runs in Docker, no local Node is needed.

```bash
docker compose -f dev/docker-compose.libredoc.yml up --build -d libredoc   # http://localhost:3000
dev/tools.sh pnpm install --frozen-lockfile
dev/tools.sh pnpm build
dev/ci/run-server-checks.sh && dev/ci/run-client-checks.sh                 # same checks as the pipeline
```

## Where things live

| Path | Content |
|---|---|
| `apps/server/src/libredoc`, `apps/client/src/libredoc` | all LibreDoc features |
| everything else in `apps` and `packages` | Docmost core, changed as little as possible |
| `dev/upstream-version.txt` | Docmost version of the core |
| `dev/upstream-ignore.txt` | Docmost paths LibreDoc leaves out, among them all Enterprise code |

- The client alias `@/ee/*` points to `src/libredoc`, so core imports stay unchanged. Features LibreDoc does not have are empty stubs there.
- LibreDoc migrations are in `apps/server/src/libredoc/database/migrations` and use their own tracking table. They run after the Docmost migrations and only add to Docmost tables.
- Enterprise code (`ee` folders, `packages/base-formula`) must never be added. `dev/ci/check-repo-licenses.sh` and `dev/check-image-licenses.sh` check this.

## New Docmost version

The workflow "Upstream" looks for a new release every week and opens a pull request, or an issue if there are conflicts.
All changes to the core: `git diff v$(cat dev/upstream-version.txt) -- apps packages ':!*/libredoc/*'` (fetch the tag from Docmost first).

After merging: run the checks, start a copy of real data once, and compare new public share routes and new outgoing connections.

## Conventions

- British English in code, tests and commits. Comments only where the code cannot explain itself.
- Version: `LIBREDOC_VERSION` in `apps/client/src/libredoc/branding/brand.ts`. The last number goes up with every change, the middle one only with a new feature.
- Changes for users go into `CHANGELOG.md`.
