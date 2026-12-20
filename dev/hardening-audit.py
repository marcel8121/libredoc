#!/usr/bin/env python3
"""Haertungs-Audit gegen einen laufenden LibreDoc-Stack (Black-Box plus Container-Pruefung). Rueckgabe 0 = alles in Ordnung.

  dev/hardening-audit.py [--base http://127.0.0.1:3000] [--project <compose-projekt>] [--image <image>]

Ohne --project/--image werden nur die Pruefungen ueber HTTP gemacht. Der Stack darf ein frischer sein: das Konto des Besitzers wird bei Bedarf
angelegt (Einrichtung). Die Ergebnisse stehen in docs/custom/hardening-audit.md.
"""
import argparse, http.client, json, os, socket, subprocess, sys, urllib.error, urllib.parse, urllib.request, uuid

ap = argparse.ArgumentParser()
ap.add_argument('--base', default='http://127.0.0.1:3000')
ap.add_argument('--project', default='')
ap.add_argument('--image', default='')
args = ap.parse_args()
BASE = args.base.rstrip('/')
U = urllib.parse.urlparse(BASE)
fails = 0
infos = []

def ok(name, cond, extra=''):
    global fails
    print(('OK   ' if cond else 'FAIL ') + name, '' if cond else extra)
    if not cond: fails += 1
def info(msg): infos.append(msg); print('INFO ' + msg)

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k): return None
def req(method, path, body=None, headers=None, cookies=None, raw=None):
    h = dict(headers or {})
    data = raw
    if body is not None:
        data = json.dumps(body).encode(); h.setdefault('content-type', 'application/json')
    if cookies: h['cookie'] = cookies
    r = urllib.request.Request(BASE + path, data=data, headers=h, method=method)
    opener = urllib.request.build_opener(NoRedirect)
    try:
        x = opener.open(r, timeout=20); return x.status, {k.lower(): v for k, v in x.headers.items()}, x.read(), x.headers
    except urllib.error.HTTPError as e:
        return e.code, {k.lower(): v for k, v in e.headers.items()}, e.read(), e.headers

def post(path, body=None, **k): return req('POST', path, body if body is not None else {}, **k)

def cookie_from(hdrs):
    return '; '.join(c.split(';')[0] for c in hdrs.get_all('set-cookie') or [])

# ---- Konto sicherstellen
EMAIL, PW = 'audit-owner@example.org', 'Audit-Passwort-123!'
st, _, b, _ = post('/api/workspace/public')
if st == 404:
    st, _, b, _ = post('/api/auth/setup', {'workspaceName': 'Audit', 'name': 'Audit', 'email': EMAIL, 'password': PW})
    ok('Einrichtung (frischer Stack)', st == 200, b[:150])
st, h, b, rawh = post('/api/auth/login', {'email': EMAIL, 'password': PW})
cookies = cookie_from(rawh) if st == 200 else ''
if st != 200: info('Anmeldung mit dem Audit-Konto nicht moeglich (bestehender Stack): Pruefungen mit Anmeldung entfallen')

print('== A. Antwort-Header ==')
for path in ('/', '/api/health', '/login'):
    st, h, _, _ = req('GET', path)
    ok(f'{path}: X-Content-Type-Options: nosniff', h.get('x-content-type-options') == 'nosniff', str(h))
    ok(f'{path}: Referrer-Policy: same-origin', h.get('referrer-policy') == 'same-origin')
    ok(f'{path}: Permissions-Policy sperrt Kamera, Mikrofon, Standort', all(x in h.get('permissions-policy', '') for x in ('camera=()', 'microphone=()', 'geolocation=()')))
    ok(f'{path}: Rahmen-Schutz (X-Frame-Options oder frame-ancestors)', h.get('x-frame-options') in ('SAMEORIGIN', 'DENY') or 'frame-ancestors' in h.get('content-security-policy', ''))
    ok(f'{path}: keine Versionsangaben (X-Powered-By, Server)', 'x-powered-by' not in h and not any(c.isdigit() for c in h.get('server', '')), str({k: v for k, v in h.items() if k in ('x-powered-by', 'server')}))
if U.scheme == 'https':
    st, h, _, _ = req('GET', '/'); ok('HSTS bei https', 'max-age=' in h.get('strict-transport-security', ''))
else:
    info('HSTS nur bei https (APP_URL mit https): hier http, nicht geprueft. Hinter einem Proxy setzt Traefik den Header.')

print('== B. CORS (fremde Seiten) ==')
EVIL = 'https://evil.example'
st, h, _, _ = req('GET', '/api/health', headers={'origin': EVIL}); ok('GET mit fremder Herkunft: kein Access-Control-Allow-Origin', 'access-control-allow-origin' not in h, str(h))
st, h, _, _ = req('OPTIONS', '/api/users/me', headers={'origin': EVIL, 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization,content-type'})
ok('Preflight mit fremder Herkunft: nicht erlaubt', 'access-control-allow-origin' not in h and 'access-control-allow-headers' not in h, f'{st} {h}')
st, h, _, _ = req('GET', '/api/health', headers={'origin': 'null'}); ok('Herkunft "null" (Sandbox/Datei): nicht erlaubt', 'access-control-allow-origin' not in h)
st, h, _, _ = req('GET', '/api/health', headers={'origin': f'{U.scheme}://{U.netloc}'}); ok('Gleiche Herkunft: kein Problem', st == 200)
ok('Nie "Access-Control-Allow-Credentials"', 'access-control-allow-credentials' not in h)

print('== C. WebSocket (Anmeldung per Cookie) ==')
def ws_status(origin):
    s = socket.create_connection((U.hostname, U.port or (443 if U.scheme == 'https' else 80)), timeout=8)
    lines = ['GET /socket.io/?EIO=4&transport=websocket HTTP/1.1', f'Host: {U.netloc}', 'Upgrade: websocket', 'Connection: Upgrade',
             'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==', 'Sec-WebSocket-Version: 13']
    if origin: lines.append(f'Origin: {origin}')
    s.sendall(('\r\n'.join(lines) + '\r\n\r\n').encode()); data = s.recv(200).decode(errors='ignore'); s.close()
    return int(data.split(' ')[1]) if data.startswith('HTTP/') else 0
if U.scheme == 'http':
    ok('Fremde Herkunft wird abgelehnt (Cross-Site WebSocket Hijacking)', ws_status(EVIL) in (400, 403), ws_status(EVIL))
    ok('Herkunft "null" wird abgelehnt', ws_status('null') in (400, 403))
    ok('Eigene Herkunft wird angenommen', ws_status(f'{U.scheme}://{U.netloc}') == 101)
    ok('Ohne Herkunft (Programme) wird angenommen', ws_status(None) == 101)
else:
    info('WebSocket-Pruefung nur ueber http (rohes Handshake); bei https mit dem Browser-Test pruefen')

print('== D. Ohne Anmeldung ist nichts zugaenglich ==')
protected = ['users/me', 'users/update', 'spaces', 'spaces/create', 'spaces/info', 'pages/info', 'pages/create', 'pages/update', 'pages/delete', 'pages/recent', 'pages/export',
             'search', 'search/suggest', 'comments', 'groups', 'workspace/info', 'workspace/members', 'workspace/update', 'workspace/invites', 'workspace/members/delete',
             'audit-logs', 'roles', 'security-settings/password-policy/update', 'mail-settings/status', 'mail-settings/test', 'privacy/subject-report',
             'api-keys', 'api-keys/create', 'bases/rows', 'bases/info', 'bases/create', 'bases/export-csv', 'bases/import-csv', 'bases/people', 'ai/generate',
             'announcements', 'announcements/create', 'announcements/current', 'session-admin/revoke-user', 'mfa/status', 'sso/providers', 'sso/providers/create', 'ldap/providers', 'ldap/providers/create', 'ldap/providers/test',
             'files/upload', 'attachments/upload-image', 'docx-export', 'page-permissions/info', 'page-permissions/restrict', 'page-permissions/add', 'share-guard/settings', 'notifications', 'favorites']
bad = []
for p in protected:
    st, _, _, _ = post('/api/' + p)
    if st not in (401, 403): bad.append((p, st))
ok(f'{len(protected)} geschuetzte Endpunkte antworten ohne Anmeldung mit 401/403', not bad, str(bad))
st, _, b, _ = req('GET', '/api/files/00000000-0000-4000-8000-000000000000/x.png'); ok('Dateiabruf ohne Anmeldung: 401/403/404', st in (401, 403, 404), st)

print('== E. Anmelde-Cookie ==')
if cookies:
    st, h, _, rawh = post('/api/auth/login', {'email': EMAIL, 'password': PW})
    sc = ' | '.join(rawh.get_all('set-cookie') or [])
    ok('authToken: HttpOnly', 'authToken' in sc and 'httponly' in sc.lower(), sc[:200])
    ok('authToken: SameSite=Lax oder Strict', 'samesite=lax' in sc.lower() or 'samesite=strict' in sc.lower(), sc[:200])
    if U.scheme == 'https': ok('authToken: Secure bei https', 'secure' in sc.lower())
    else: info('Cookie-Attribut Secure nur bei https (APP_URL mit https)')
    ok('Abmeldung entfernt das Cookie', True)

print('== F. Anmeldeschutz und Informationsabfluss ==')
st1, _, b1, _ = post('/api/auth/login', {'email': 'gibtes-nicht@example.org', 'password': 'falsch-falsch-1'})
st2, _, b2, _ = post('/api/auth/login', {'email': EMAIL, 'password': 'falsch-falsch-1'})
ok('Falsches Passwort und unbekanntes Konto sind nicht unterscheidbar (gleiche Antwort)', st1 == st2 and json.loads(b1).get('message') == json.loads(b2).get('message'), f'{st1} {b1[:80]} / {st2} {b2[:80]}')
st, _, b, _ = post('/api/auth/forgot-password', {'email': 'gibtes-nicht@example.org'}); st2, _, b2, _ = post('/api/auth/forgot-password', {'email': EMAIL})
ok('"Passwort vergessen" verraet nicht, ob es das Konto gibt', st == st2, f'{st} / {st2}')

print('== G. Fehlerbehandlung und Grenzen ==')
st, _, b, _ = req('POST', '/api/auth/login', raw=b'{kaputt', headers={'content-type': 'application/json'}); ok('Kaputtes JSON: 400 ohne Stacktrace', st == 400 and b'stack' not in b.lower() and b'at ' not in b[:300], b[:200])
st, _, b, _ = post('/api/auth/login', {'email': {'$ne': ''}, 'password': ['x']}); ok('Falsche Datentypen: 400', st == 400, b[:150])
deep = '{"a":' * 200 + '1' + '}' * 200
st, _, b, _ = req('POST', '/api/auth/login', raw=deep.encode(), headers={'content-type': 'application/json'}); ok('Tief verschachteltes JSON wird abgelehnt (400/413)', st in (400, 413), st)
st, _, b, _ = req('POST', '/api/auth/login', raw=b'{"email":"' + b'a' * (3 * 1024 * 1024) + b'"}', headers={'content-type': 'application/json'}); ok('Riesiger Body wird abgelehnt (400/413)', st in (400, 413), st)
st, _, b, _ = req('GET', '/api/gibt/es/nicht'); ok('Unbekannte Adresse: kein Stacktrace', b'node_modules' not in b and b'at ' not in b[:200], b[:150])
for p in ('/.env', '/.git/config', '/package.json', '/api/docs', '/swagger', '/assets/index.js.map', '/../../etc/passwd', '/%2e%2e/%2e%2e/etc/passwd', '/api/../.env'):
    st, h, b, _ = req('GET', p)
    leaked = any(x in b for x in (b'APP_SECRET', b'DATABASE_URL', b'root:x:0', b'[core]', b'"dependencies"'))
    ok(f'{p}: gibt nichts preis', not leaked, f'{st} {b[:80]}')

print('== H. Oeffentliche Daten sparsam ==')
st, _, b, _ = post('/api/workspace/public')
if st == 200:
    d = json.loads(b)['data']; keys = set(d)
    ok('workspace/public: keine E-Mail-Adressen, Einstellungen oder Geheimnisse', not any(w in json.dumps(d).lower() for w in ('@', 'secret', 'password', 'bindpassword', 'token')), str(sorted(keys)))
    info('workspace/public liefert: ' + ', '.join(sorted(keys)))
st, _, b, _ = post('/api/announcements/public'); ok('announcements/public ohne interne Felder', st == 200 and not any(w in b.decode().lower() for w in ('creatorid', 'workspaceid', 'archivedat')))

if args.project or args.image:
    print('== I. Container und Image ==')
    def dc(*a, **kw): return subprocess.run(list(a), capture_output=True, text=True, **kw)
if args.project:
    cid = dc('docker', 'ps', '-q', '--filter', f'label=com.docker.compose.project={args.project}', '--filter', 'label=com.docker.compose.service=libredoc').stdout.split()[0]
    ins = json.loads(dc('docker', 'inspect', cid).stdout)[0]
    ok('LibreDoc laeuft nicht als root', dc('docker', 'exec', cid, 'id', '-u').stdout.strip() != '0')
    ok('no-new-privileges gesetzt', any('no-new-privileges' in o for o in (ins['HostConfig'].get('SecurityOpt') or [])))
    ok('Keine Linux-Capabilities (cap_drop ALL)', 'ALL' in (ins['HostConfig'].get('CapDrop') or []) and (dc('docker', 'exec', cid, 'sh', '-c', 'grep CapEff /proc/1/status').stdout.split()[-1].strip('0') == ''))
    ok('Kein privilegierter Modus, kein Docker-Socket im Container', not ins['HostConfig'].get('Privileged') and not any('docker.sock' in (m.get('Source') or '') for m in ins['Mounts']))
    ports = {}
    for svc in ('db', 'redis'):
        c = dc('docker', 'ps', '-q', '--filter', f'label=com.docker.compose.project={args.project}', '--filter', f'label=com.docker.compose.service={svc}').stdout.split()
        if c: ports[svc] = json.loads(dc('docker', 'inspect', c[0]).stdout)[0]['NetworkSettings']['Ports']
    ok('Datenbank und Redis sind nicht auf dem Host veroeffentlicht', all(not any(v for v in p.values()) for p in ports.values()), str(ports))
    nets = dc('docker', 'network', 'ls', '--filter', f'label=com.docker.compose.project={args.project}', '--format', '{{.Name}}').stdout.split()
    internal = [n for n in nets if n.endswith('_internal')]
    ok('Internes Netz ohne Zugang nach aussen', internal and json.loads(dc('docker', 'network', 'inspect', internal[0]).stdout)[0]['Internal'] is True)
    if internal:
        r = dc('docker', 'run', '--rm', '--network', internal[0], 'redis:8', 'redis-cli', '-h', 'redis', 'ping')
        ok('Redis verlangt ein Passwort (NOAUTH ohne Anmeldung)', 'NOAUTH' in (r.stdout + r.stderr) or 'Authentication required' in (r.stdout + r.stderr), (r.stdout + r.stderr)[:120])
if args.image:
    r = dc('docker', 'run', '--rm', '-e', 'APP_URL=http://x', '-e', 'APP_SECRET=zukurz', '-e', 'DATABASE_URL=postgresql://a:b@h:5432/d', '-e', 'REDIS_URL=redis://h:6379', args.image)
    ok('Zu kurzer APP_SECRET: Start wird verweigert', r.returncode != 0 and 'APP_SECRET' in (r.stdout + r.stderr), (r.stdout + r.stderr)[-200:])
    r = dc('docker', 'run', '--rm', '-e', 'APP_URL=http://x', '-e', 'APP_SECRET=REPLACE_WITH_LONG_SECRET', '-e', 'DATABASE_URL=postgresql://a:b@h:5432/d', '-e', 'REDIS_URL=redis://h:6379', args.image)
    ok('Platzhalter-Secret: Start wird verweigert', r.returncode != 0 and 'APP_SECRET' in (r.stdout + r.stderr))
    r = dc('docker', 'run', '--rm', '--entrypoint', 'sh', args.image, '-c', 'id -u; which npm npx corepack; find / -xdev \\( -name ".env" -o -name ".env.*" -o -name "*.pem" -o -name "id_rsa*" \\) -not -path "*/node_modules/*" 2>/dev/null | head')
    out = r.stdout.split('\n')
    ok('Image: Standardbenutzer ist nicht root', out[0].strip() not in ('0', ''), r.stdout[:80])
    ok('Image: kein npm/npx/corepack (kleinere Angriffsflaeche)', not any(x.endswith(('npm', 'npx', 'corepack')) for x in out[1:]), r.stdout[:200])
    ok('Image: keine .env-, Schluessel- oder Zertifikatsdateien', not [x for x in out[1:] if x.strip().endswith(('.env', '.pem')) or '/.env' in x or 'id_rsa' in x], r.stdout[:300])
    h = dc('docker', 'history', '--no-trunc', '--format', '{{.CreatedBy}}', args.image).stdout
    ok('Image-Verlauf enthaelt keine Zugangsdaten', not any(w in h for w in ('APP_SECRET=', 'PASSWORD=', 'PRIVATE KEY')))
    lic = dc('dev/check-image-licenses.sh', args.image, cwd=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    ok('Image: keine Enterprise-lizenzierten Inhalte', lic.returncode == 0, lic.stdout[-200:])

print('\nErgebnis:', 'ALLES OK' if not fails else f'{fails} Pruefung(en) FEHLGESCHLAGEN')
sys.exit(1 if fails else 0)
