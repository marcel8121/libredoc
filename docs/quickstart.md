# Quickstart

Replace everything in `CAPITAL LETTERS` or `<angle brackets>` with your own values.

## 1. Prepare folders and permissions

```bash
mkdir -p libredoc/data/{storage,db,redis} && cd libredoc
sudo chown -R 1000:1000 data/storage
```

LibreDoc runs in a container as the user `node` (UID 1000), not as root. If Docker creates the `data/storage` folder itself, it belongs to root, and **every upload fails** (profile picture, images, attachments). The log will then show `Error uploading file to drive`. LibreDoc warns of this on start-up: `docker logs libredoc | grep StorageCheck`.

## 2. Environment file

```env
APP_SECRET= #openssl_rand_-hex_32
DB_PASSWORD= #openssl_rand_-hex_24
REDIS_PASSWORD= #openssl_rand_-hex_24

# Optional: if using traefik
#LIBREDOC_HOST=https://docs.example.tld

# Optional: local AI
#AI_DRIVER=ollama
#AI_COMPLETION_MODEL=llama3.1:8b
#OLLAMA_API_URL=http://ollama:11434
#ALLOWED_PRIVATE_NETWORKS=192.168.1.0/24
```

Generate values: `openssl rand -hex 32` (for `APP_SECRET`) and `openssl rand -hex 24` (for passwords, letters and numbers only).
**Never change `APP_SECRET` afterwards** and keep it separate from your backups: this ensures that SSO and LDAP credentials, as well as 2FA, are encrypted.
Protect the file: `chmod 600 .env`.

## 3. `compose.yaml`

```yaml
services:
  libredoc:
    image: ghcr.io/marcel8121/libredoc:latest
    container_name: libredoc
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
      redis:
        condition: service_healthy
    env_file:
      - .env
    environment:
      DATABASE_URL: postgresql://libredoc:${DB_PASSWORD}@libredoc-db:5432/libredoc
      REDIS_URL: redis://:${REDIS_PASSWORD}@libredoc-redis:6379
    volumes:
      - ./data/storage:/app/data/storage
#    networks:
#      - proxy
#      - internal
     # Optional: when using traefik
#    labels:
#      - "traefik.enable=true"
#      - "traefik.docker.network=proxy"
#      - "traefik.http.routers.libredoc.entrypoints=http"
#      - "traefik.http.routers.libredoc.rule=Host(`${LIBREDOC_HOST}`)"
#      - "traefik.http.routers.libredoc.middlewares=libredoc-https-redirect"
#      - "traefik.http.middlewares.libredoc-https-redirect.redirectscheme.scheme=https"
#      - "traefik.http.routers.libredoc-secure.entrypoints=https"
#      - "traefik.http.routers.libredoc-secure.rule=Host(`${LIBREDOC_HOST}`)"
#      - "traefik.http.routers.libredoc-secure.tls=true"
#      - "traefik.http.routers.libredoc-secure.service=libredoc"
#      - "traefik.http.services.libredoc.loadbalancer.server.port=3000"

  db:
    image: postgres:18
    container_name: libredoc-db
    restart: unless-stopped
    environment:
      POSTGRES_DB: libredoc
      POSTGRES_USER: libredoc
      POSTGRES_PASSWORD: ${DB_PASSWORD}
    volumes:
      - ./data/db:/var/lib/postgresql
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U libredoc -d libredoc"]
      interval: 10s
      timeout: 5s
      retries: 10
#    networks:
#      - internal

  redis:
    image: redis:8
    container_name: libredoc-redis
    restart: unless-stopped
    command: ["sh", "-c", "exec redis-server --appendonly yes --maxmemory-policy noeviction --requirepass \"$$REDIS_PASSWORD\""]
    environment:
      REDIS_PASSWORD: ${REDIS_PASSWORD}
      REDISCLI_AUTH: ${REDIS_PASSWORD}
    volumes:
      - ./data/redis:/data
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 10s
      timeout: 3s
      retries: 10
#    networks:
#      - internal

#networks:
#  proxy:
#    external: true     # public facing network
#  internal:
#    internal: true     # backend network  
```

## 4. OIDC (example Authelia)

**Order:** LibreDoc does not recognize the redirect URL (callback) until after the provider has been saved. Therefore: first create it in LibreDoc, copy the URL, then enter it in Authelia.

### 4.1 Generate a Client Secret
```bash
docker run --rm authelia/authelia:latest authelia crypto hash generate pbkdf2 --variant sha512 --random --random.length 72 --random.charset alphanumeric
```
The output consists of two parts: **Random Password** (which you enter in LibreDoc) and **Digest** (which goes into the Authelia configuration). Although ciphertext in plaintext (`$plaintext$...`) also works, it is less secure. Thus not recommended.

### 4.2 Setting up in LibreDoc
Settings → Security & SSO → Add provider:

| Field | Value |
|---|---|
| Button name | e.g. `Authelia` |
| Issuer URL | `https://auth.example.tld`, **https**, exactly as in the Discovery document (`https://auth.example.tld/.well-known/openid-configuration`), usually without a trailing slash |
| Client ID | `libredoc` |
| Client Secret | the random password from 4.1 |
| Additional scopes | leave blank; only `groups` if groups are to be synchronised (see 4.4) |
| Allow registration | off: only existing members (with the same verified email address) may log in |

After clicking ‘Save’, LibreDoc displays the **redirect URL**: `https://docs.example.tld/api/sso/<ID>/callback`. Copy it.

### 4.3 In Authelia eintragen
In the `configuration.yml` file under `identity_providers.oidc.clients`:

```yaml
      - client_id: “libredoc”
        client_name: “LibreDoc”
        client_secret: '$pbkdf2-sha512$...DIGEST_AUS_4.1...'
        public: false
        authorisation_policy: “two_factor”
        require_pkce: false
        pkce_challenge_method: ''
        redirect_uris:
          - “https://docs.example.tld/api/sso/<ID>/callback”
        scopes:
          - “openid”
          - “profile”
          - “email”
          # - “groups”          # for group synchronisation only
        response_types:
          - 'code'
        grant_types:
          - “authorization_code”
        access_token_signed_response_alg: “none”
        userinfo_signed_response_alg: “none”
        token_endpoint_auth_method: “client_secret_basic”
```

Then restart Authelia. On the LibreDoc login page, ‘Continue with Authelia’ will appear.

### 4.4 Groups (optional)
Groups from Authelia can be mirrored in LibreDoc groups: in Authelia, add `- “groups”` to `scopes`; in LibreDoc, enter `groups` under “Additional scopes”, enable “Synchronise groups on login” and, optionally, specify a mandatory group.

### 4.5 Important before enabling “Enforce SSO”
Test this using your own account first. “Enforce SSO” disables password login for everyone, including the owner.

---

# Backup and Restore

There are Backup and Restore scripts. See the `scripts/` folder.
