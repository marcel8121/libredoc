# Rauchtest Haertung: API-Schluessel mit Schreibrecht erreichen keine Verwaltungsendpunkte.
import json, sys, time, subprocess, urllib.request, urllib.error, http.cookiejar
B = 'http://localhost:3000/api/'

class S:
    def __init__(s, key=None):
        s.cj = http.cookiejar.CookieJar()
        s.o = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.cj))
        s.key = key
    def post(s, p, b=None):
        h = {'content-type': 'application/json'}
        if s.key: h['authorization'] = 'Bearer ' + s.key
        r = urllib.request.Request(B + p, data=json.dumps(b or {}).encode(), headers=h)
        try:
            x = s.o.open(r); return x.status, json.loads(x.read() or b'null')
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b'null')

def ok(n, c, x=''):
    print(('OK   ' if c else 'FAIL ') + n, '' if c else x)
    if not c: sys.exit(1)

subprocess.run('docker compose -f dev/docker-compose.libredoc.yml exec -T redis redis-cli flushall', shell=True, capture_output=True)
time.sleep(1)
o = S(); st, d = o.post('auth/login', {'email': 'admin@example.org', 'password': 'Testpasswort-123!'})
ok('Anmeldung', st == 200, str((st, d)))

st, d = o.post('api-keys/create', {'name': 'haertung-test', 'access': 'write', 'expiresAt': time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(time.time() + 3600))})
ok('Schluessel mit Schreibrecht angelegt', st == 200, str((st, d)))
data = d['data']; key = data.get('token') or data.get('apiKey') or data.get('key')
kid = data.get('id') or (data.get('apiKey') or {}).get('id')
ok('Schluesseltext erhalten', bool(key), str(d)[:200])
k = S(key)

# (Pfad, Koerper): jeweils Sitzung erlaubt (nicht 401/403), Schluessel verboten (403)
ENDPOINTS = [
    ('roles', {}), ('roles/create', {}), ('roles/group-role', {}),
    ('mfa/members', {}), ('mfa/reset-user', {'userId': '00000000-0000-4000-8000-000000000000'}),
    ('mfa/disable', {}), ('mfa/backup-codes', {}), ('mfa/status', {}),
    ('sso/providers', {}), ('sso/providers/create', {}),
    ('ldap/providers', {}), ('ldap/providers/create', {}),
    ('login-guard/status', {}), ('login-guard/unlock', {}),
    ('audit-logs', {}), ('audit-logs/settings', {}), ('audit-logs/settings/update', {}),
    ('security-settings/password-policy/update', {}),
    ('page-permissions/info', {'pageId': '00000000-0000-4000-8000-000000000000'}),
    ('page-permissions/add', {}),
    ('api-keys', {}),
    ('share-guard/settings', {}), ('share-guard/update', {}),
]
for path, body in ENDPOINTS:
    st, d = k.post(path, body)
    ok(f'Schluessel abgewiesen: {path}', st == 403 and 'interactive user session' in str(d), str((st, d))[:200])
    st, d = o.post(path, body)
    ok(f'Sitzung nicht abgewiesen: {path}', st not in (401, 403) or 'interactive' not in str(d), str((st, d))[:200])

st, d = o.post('api-keys/revoke', {'apiKeyId': kid}); ok('Schluessel widerrufen', st == 200, str((st, d)))
print('ALLES OK')
