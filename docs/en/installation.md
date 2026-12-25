# Installation

You need Docker with Compose, about 2 GB of RAM and a reverse proxy with HTTPS (e.g. Traefik, Caddy, nginx).

## Set up
1. Save `docker-compose.example.yml` as `docker-compose.yml` and `.env.example` as `.env`.
2. Fill in the four values in `.env`, then:
   ```bash
   chmod 600 .env
   mkdir -p data/storage && sudo chown 1000:1000 data/storage
   docker compose up -d
   ```
3. Point the proxy to `127.0.0.1:3000` and allow WebSockets.
4. Open the address and create the first account. It becomes the owner.

If the proxy itself runs in Docker, give it and LibreDoc a shared network and remove `ports`.

## Required values in `.env`

| Name | Meaning |
|---|---|
| `APP_URL` | Address exactly as in the browser, e.g. `https://docs.example.org` |
| `APP_SECRET` | Key for sessions and stored credentials. Keep it separate from backups. |
| `DB_PASSWORD`, `REDIS_PASSWORD` | Letters and digits only |

## Other values (only if needed)

| Name | Default | Meaning |
|---|---|---|
| `ALLOWED_PRIVATE_NETWORKS` | empty | Internal networks LibreDoc may contact, e.g. `10.20.0.5/32` for an AI server |
| `NODE_EXTRA_CA_CERTS` | empty | Path in the container to your own CA, for OpenID Connect and email |
| `TZ` | `UTC` | Time zone for `today()` and `now()` in formulas, e.g. `Europe/London` |
| `DRAWIO_URL` | off | Your own draw.io server |
| `DISABLE_LINK_PREVIEWS` | `true` | `false`: the server fetches linked pages for previews |
| `FILE_UPLOAD_SIZE_LIMIT` | `50mb` | Largest file |
| `LOGIN_LOCK_ATTEMPTS` / `LOGIN_LOCK_MINUTES` | `10` / `15` | Account lock after wrong passwords, `0` = off |
| `LOGIN_IP_LIMIT` | `60` | Sign-in attempts per minute and IP address |
| `JWT_TOKEN_EXPIRES_IN` | `14d` | Longest duration of a session |
| `SESSION_IDLE_TIMEOUT_MINUTES` | `480` | Sign-out when idle, at least 30, `0` = off |
| `SHARE_MAX_EXPIRY_DAYS` | `0` | Longest lifetime of public links in days, `0` = no limit |
| `APP_SECRET_PREVIOUS` | empty | Only when changing `APP_SECRET` |

## Update
Back up first, then run `docker compose pull && docker compose up -d`.
For real use, enter an exact version instead of `latest`. `edge` is for testing only.

## Back up and restore
```bash
scripts/backup.sh
```
```bash
scripts/restore.sh backups/<folder>
```
- The backup contains the database and files, **not** the `.env`.
- Encrypted: `BACKUP_PASSPHRASE_FILE=/path/passphrase scripts/backup.sh`
- Restoring replaces all data and needs the same `APP_SECRET`.

## Change `APP_SECRET`
1. Back up.
2. Enter the old value as `APP_SECRET_PREVIOUS` and the new one as `APP_SECRET`, then run `docker compose up -d`.
3. Check the conversion in the log, then remove `APP_SECRET_PREVIOUS`.

Afterwards everyone signs in again and creates new 2FA backup codes.

## Move from Docmost
Back up, stop Docmost and start LibreDoc with the same database, storage and `APP_SECRET`.
Docmost must not be newer than the Docmost core of LibreDoc (see **About LibreDoc**).

## Problems

| Problem | Solution |
|---|---|
| Uploads fail | `sudo chown -R 1000:1000 data/storage` |
| Editing does not work | Allow WebSockets on the proxy, check `APP_URL` |
| Start fails | `docker compose logs libredoc`, usually a value in `.env` is missing |
