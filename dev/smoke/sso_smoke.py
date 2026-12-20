#!/usr/bin/env python3
"""Rauchtest fuer OIDC-Anmeldung gegen dev/smoke/mock-oidc.mjs (siehe dev/smoke/README.md)."""
import json, subprocess, sys, time, urllib.request, urllib.parse, http.cookiejar

B = 'http://localhost:3000'
MOCK = 'http://localhost:9000'
import os
ISSUER = os.environ.get('OIDC_TEST_ISSUER', 'http://oidc-test:9000')
DC = 'docker compose -f dev/docker-compose.libredoc.yml exec -T '

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k): return None

class S:
    def __init__(s):
        s.cj = http.cookiejar.CookieJar()
        s.o = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.cj), NoRedirect)
    def req(s, method, url, data=None):
        r = urllib.request.Request(url, data=json.dumps(data).encode() if data is not None else None,
                                   headers={'content-type': 'application/json'} if data is not None else {}, method=method)
        try:
            x = s.o.open(r); return x.status, x.read(), {k.title(): v for k, v in x.headers.items()}
        except urllib.error.HTTPError as e:
            return e.code, e.read(), {k.title(): v for k, v in e.headers.items()}
    def post(s, p, b=None):
        st, body, _ = s.req('POST', f'{B}/api/{p}', b if b is not None else {})
        try: return st, json.loads(body or b'null')
        except Exception: return st, body
    def names(s): return [c.name for c in s.cj]
    def browser_login(s, pid, mode='login', redirect=None):
        """Folgt der Weiterleitungskette wie ein Browser, gibt die Zieladresse zurueck."""
        q = {'mode': mode}
        if redirect: q['redirect'] = redirect
        st, _, h = s.req('GET', f'{B}/api/sso/{pid}/login?' + urllib.parse.urlencode(q))
        if st != 302: return f'ERR-start-{st}'
        loc = h['Location']
        if not loc.startswith(ISSUER.rstrip('/')): return loc
        st, _, h = s.req('GET', loc.replace(ISSUER.rstrip('/'), MOCK))
        assert st == 302, st
        st, _, h = s.req('GET', h['Location'])
        return h.get('Location', f'ERR-{st}')

def ok(n, c, x=''):
    print(('OK   ' if c else 'FAIL ') + n, '' if c else x)
    if not c: sys.exit(1)

sh = lambda c: subprocess.run(c, shell=True, capture_output=True, text=True).stdout.strip()
q = lambda s: sh(DC + 'db psql -U libredoc -d libredoc -Atc "' + s.replace('"', '\\"') + '"')
def mock(path, obj): S().req('POST', MOCK + path, obj)
def user(**kw):
    base = dict(sub='u-ada', email='ada@example.org', email_verified=True, name='Ada Lovelace', groups=[])
    base.update(kw); mock('/_user', base); mock('/_tamper', {})

sh(DC + 'redis redis-cli flushall'); time.sleep(1)
EM, PW = 'admin@example.org', 'Testpasswort-123!'
o = S(); o.post('auth/login', {'email': EM, 'password': PW})
q("delete from auth_providers where type='oidc'")
base = dict(name='Test-IdP', issuer=ISSUER, clientId='libredoc', clientSecret='test-secret')

if sys.argv[1:] == ['default']:
    st, d = o.post('sso/providers/create', base)
    ok('http-Aussteller ist standardmaessig verboten (400)', st == 400 and 'https' in str(d), str((st, d)))
    print('ALLES OK (default)'); sys.exit(0)

st, d = o.post('sso/providers/create', {**base, 'issuer': 'ftp://x'}); ok('ftp-Aussteller abgelehnt', st == 400, str((st, d)))
st, d = o.post('sso/providers/create', {**base, 'issuer': 'file:///etc/passwd'}); ok('file-Aussteller abgelehnt', st == 400)
st, d = o.post('sso/providers/create', {**base, 'scopes': 'groups'}); ok('Anbieter angelegt', st == 200, str((st, d))); pid = d['data']['id']
ok('Callback-URL angegeben', d['data']['callbackUrl'].endswith(f'/api/sso/{pid}/callback'))
raw = q(f"select oidc_client_secret from auth_providers where id='{pid}'")
ok('Client-Secret verschluesselt in DB', raw.startswith('lr1:') and 'test-secret' not in raw)
st, d = o.post('sso/providers'); ok('Liste ohne Secret', 'test-secret' not in json.dumps(d) and d['data']['items'][0]['scopes'] == 'openid email profile groups')
st, d = o.post('sso/providers/update', {'id': pid, 'issuer': 'https://evil.example.org'}); ok('Aussteller-Aenderung ohne Secret abgelehnt (400)', st == 400 and 'client secret' in str(d), str((st, d)))
public = S().post('workspace/public')[1]; ok('Oeffentliche Anbieterliste ohne Secret/Issuer', 'test-secret' not in json.dumps(public))

# --- ohne Konto, Anmeldung nicht erlaubt
user(email='neu@example.org', sub='u-neu', name='Neu Person')
a = S(); t = a.browser_login(pid)
ok('Ohne Konto und ohne Registrierung: Fehler', t.startswith('/login?ssoError=') and 'authToken' not in a.names(), t)
ok('Es wurde kein Konto angelegt', q("select count(*) from users where email='neu@example.org'") == '0')

# --- Registrierung erlaubt
o.post('sso/providers/update', {'id': pid, 'allowSignup': True})
a = S(); t = a.browser_login(pid, redirect='/s/general')
ok('Neues Konto per SSO, Weiterleitung auf Ziel', t == '/s/general' and 'authToken' in a.names(), t)
st, d = a.post('users/me'); ok('Sitzung gueltig, Name/E-Mail aus Anbieter', d['data']['user']['email'] == 'neu@example.org' and d['data']['user']['name'] == 'Neu Person', str(d)[:200])
ok('E-Mail als bestaetigt markiert, Zufallspasswort', q("select email_verified_at is not null and has_generated_password from users where email='neu@example.org'") == 't')
ok('Verknuepfung gespeichert', q("select count(*) from auth_accounts where provider_user_id='u-neu'") == '1')
a2 = S(); t = a2.browser_login(pid)
ok('Zweiter Login mit gleicher Kennung nutzt dasselbe Konto', 'authToken' in a2.names() and q("select count(*) from users where email='neu@example.org'") == '1', t)
# Lokales Passwort-Login fuer reines SSO-Konto ist unmoeglich (Zufallspasswort)
st, _ = S().post('auth/login', {'email': 'neu@example.org', 'password': 'irgendwas-12345'}); ok('Kein lokales Login mit unbekanntem Passwort', st == 401)

# --- offener Redirect
user(email='neu@example.org', sub='u-neu')
for bad in ['//evil.example', 'https://evil.example', '/\\evil']:
    a = S(); t = a.browser_login(pid, redirect=bad)
    ok(f'Offener Redirect verhindert ({bad})', t == '/home', t)

# --- Verknuepfung bestehender Konten nur mit bestaetigter E-Mail
user(email='h@example.org', sub='u-h', email_verified=False, name='H')
a = S(); t = a.browser_login(pid)
ok('Bestehende E-Mail, nicht bestaetigt: abgelehnt (kein Account-Takeover)', t.startswith('/login?ssoError=') and 'authToken' not in a.names(), t)
user(email='h@example.org', sub='u-h', email_verified=True, name='H')
a = S(); t = a.browser_login(pid)
ok('Bestaetigte E-Mail: Konto verknuepft', 'authToken' in a.names(), t)
ok('...mit dem bestehenden Konto', q("select count(*) from users where email='h@example.org'") == '1')

# --- Manipulation
user(email='neu@example.org', sub='u-neu')
mock('/_tamper', {'state': True}); a = S(); t = a.browser_login(pid)
ok('Falscher state abgelehnt', t.startswith('/login?ssoError=') and 'authToken' not in a.names(), t)
user(email='neu@example.org', sub='u-neu'); mock('/_tamper', {'nonce': True}); a = S(); t = a.browser_login(pid)
ok('Falscher nonce abgelehnt', t.startswith('/login?ssoError=') and 'authToken' not in a.names(), t)
user(email='neu@example.org', sub='u-neu'); mock('/_tamper', {'iss': True}); a = S(); t = a.browser_login(pid)
ok('Falscher Aussteller im ID-Token abgelehnt', t.startswith('/login?ssoError=') and 'authToken' not in a.names(), t)
mock('/_tamper', {})
st, _, h = S().req('GET', f'{B}/api/sso/{pid}/callback?code=abc&state=xyz'); ok('Callback ohne State-Cookie abgelehnt', st == 302 and 'ssoError' in h['Location'])
a = S(); st, _, h = a.req('GET', f'{B}/api/sso/{pid}/login'); loc = h['Location']
ok('Autorisierungs-URL enthaelt PKCE S256, state, nonce, scope inkl. groups', all(x in loc for x in ['code_challenge_method=S256', 'state=', 'nonce=', 'groups']), loc)
ok('State-Cookie ist httpOnly und verschluesselt', any(c.name == 'libredocSsoState' and c.has_nonstandard_attr('HttpOnly') for c in a.cj) and 'codeVerifier' not in str(h))

# --- Minimal-ID-Token: Profil kommt aus UserInfo
user(email='info@example.org', sub='u-info', name='Via Userinfo'); mock('/_tamper', {'minimalIdToken': True})
a = S(); t = a.browser_login(pid)
ok('E-Mail/Name aus UserInfo nachgeladen', 'authToken' in a.names() and q("select name from users where email='info@example.org'") == 'Via Userinfo', t)
mock('/_tamper', {})
user(email='x', sub='u-noemail', name='Ohne'); S().req('POST', MOCK + '/_user', {'sub': 'u-noemail', 'name': 'Ohne', 'omitEmail': True, 'groups': []})
a = S(); t = a.browser_login(pid); ok('Ohne E-Mail kein Konto', t.startswith('/login?ssoError=') and 'authToken' not in a.names(), t)

# --- Gruppen
st, d = o.post('groups/create', {'name': 'Controlling', 'description': 'manuell'}); gid = d['data']['id']
st, d = o.post('groups/create', {'name': 'Finanz', 'description': 'von Hand (Namenskollision)'})
o.post('sso/providers/update', {'id': pid, 'groupClaim': 'groups', 'groups': {'sync': True, 'createGroups': True, 'prefix': 'LibreDoc-', 'mappings': [{'ldapGroup': 'Domain Admins', 'groupId': gid}]}})
user(email='grp@example.org', sub='u-grp', name='Grp Person', groups=['LibreDoc-Finanz', 'LibreDoc-Recht', 'Domain Admins', 'Irgendwas'])
a = S(); t = a.browser_login(pid); ok('Login mit Gruppen', 'authToken' in a.names(), t)
uid = a.post('users/me')[1]['data']['user']['id']
grp = q(f"select g.name||':'||g.is_external from group_users gu join groups g on g.id=gu.group_id where gu.user_id='{uid}' order by 1").split('\n')
print('   Gruppen:', grp)
ok('Zuordnung (Controlling) + angelegt (Recht, ohne Praefix)', 'Controlling:false' in grp and 'Recht:true' in grp, str(grp))
ok('Namenskollision "Finanz" nicht uebernommen', 'Finanz:false' not in grp and 'Finanz:true' not in grp, str(grp))
ok('Gruppe ohne Praefix nicht angelegt', not any(x.startswith('Irgendwas') for x in grp))
user(email='grp@example.org', sub='u-grp', name='Grp Person', groups=['LibreDoc-Finanz'])
a = S(); a.browser_login(pid)
grp = q(f"select g.name||':'||g.is_external from group_users gu join groups g on g.id=gu.group_id where gu.user_id='{uid}' order by 1").split('\n')
ok('Verlorene Gruppen werden entfernt, andere bleiben (Standardgruppe)', 'Recht:true' not in grp and 'Controlling:false' not in grp and any(x.startswith('Everyone') for x in grp), str(grp))
# Gruppen aus UserInfo, wenn nicht im ID-Token
user(email='grp@example.org', sub='u-grp', name='Grp Person', groups=['LibreDoc-Recht']); mock('/_tamper', {'noGroupsInIdToken': True})
a = S(); a.browser_login(pid)
ok('Gruppen aus UserInfo nachgeladen', q(f"select count(*) from group_users gu join groups g on g.id=gu.group_id where gu.user_id='{uid}' and g.name='Recht'") == '1')
mock('/_tamper', {})

# --- Pflichtgruppe
o.post('sso/providers/update', {'id': pid, 'groups': {'requiredGroup': 'LibreDoc-Users'}})
user(email='grp@example.org', sub='u-grp', groups=['LibreDoc-Finanz'])
a = S(); t = a.browser_login(pid); ok('Nicht in Pflichtgruppe: abgewiesen', t.startswith('/login?ssoError=') and 'authToken' not in a.names(), t)
user(email='grp@example.org', sub='u-grp', groups=['LibreDoc-Users'])
a = S(); t = a.browser_login(pid); ok('In Pflichtgruppe: erlaubt', 'authToken' in a.names(), t)
o.post('sso/providers/update', {'id': pid, 'groups': {'requiredGroup': ''}})

# --- Domain-Beschraenkung des Arbeitsbereichs
st, d = o.post('workspace/update', {'emailDomains': ['example.org']}); ok('Domain-Beschraenkung gesetzt', st == 200, str((st, d))[:150])
user(email='fremd@evil.test', sub='u-evil', name='Fremd')
a = S(); t = a.browser_login(pid); ok('Fremde E-Mail-Domain abgewiesen', t.startswith('/login?ssoError=') and 'authToken' not in a.names() and q("select count(*) from users where email='fremd@evil.test'") == '0', t)
o.post('workspace/update', {'emailDomains': []})

# --- Konto deaktiviert
q("update users set deactivated_at=now() where email='neu@example.org'")
user(email='neu@example.org', sub='u-neu'); a = S(); t = a.browser_login(pid)
ok('Deaktiviertes Konto kann sich nicht per SSO anmelden', t.startswith('/login?ssoError=') and 'authToken' not in a.names(), t)
q("update users set deactivated_at=null where email='neu@example.org'")

# --- Verknuepfen/Trennen im Profil
h = S(); h.post('auth/login', {'email': 'h@example.org', 'password': '123456789012'})
st, d = h.post('sso/accounts'); ok('Verbundene Konten (h)', st == 200 and len(d['data']['items']) == 1, str(d))
st, d = h.post('sso/accounts/unlink', {'id': pid}); ok('Trennen erlaubt (h hat eigenes Passwort)', st == 200, str((st, d)))
user(email='h@example.org', sub='u-h-neu', email_verified=True, name='H')
t = h.browser_login(pid, mode='link'); ok('Verbinden im Profil', t.endswith('ssoLinked=1'), t)
user(email='neu@example.org', sub='u-h-neu', name='N'); n = S(); n.post('auth/login', {'email': EM, 'password': PW})
t = n.browser_login(pid, mode='link'); ok('Dieselbe Kennung kann nicht zwei Konten gehoeren', 'ssoError' in t, t)
st, d = S().post('sso/accounts'); ok('Verbundene Konten nur angemeldet', st == 401)
sso_only = S(); user(email='neu@example.org', sub='u-neu'); sso_only.browser_login(pid)
st, d = sso_only.post('sso/accounts/unlink', {'id': pid}); ok('Reines SSO-Konto darf sich nicht aussperren (Passwort setzen)', st == 400, str((st, d)))

# --- Rechte
st, d = h.post('sso/providers'); ok('Ohne settings-Recht keine Anbieterliste (403)', st == 403)
st, d = h.post('sso/providers/create', base); ok('Ohne settings-Recht kein Anlegen (403)', st == 403)

# --- SSO erzwingen
st, d = o.post('workspace/update', {'enforceSso': True}); ok('SSO erzwingen', st == 200, str((st, d))[:120])
st, d = S().post('auth/login', {'email': EM, 'password': PW}); ok('Passwort-Login gesperrt', st == 400 and 'enforced' in str(d), str((st, d)))
user(email='neu@example.org', sub='u-neu'); a = S(); t = a.browser_login(pid); ok('SSO-Login funktioniert weiter', 'authToken' in a.names(), t)
a.post('workspace/update', {'enforceSso': False})
q("update workspaces set enforce_sso=false")

# --- Audit
o = S(); o.post('auth/login', {'email': EM, 'password': PW}); time.sleep(1)
st, d = o.post('audit-logs', {'limit': 200, 'event': 'user.'}); reasons = {i['metadata'].get('reason') for i in d['data']['items'] if i['event'] == 'user.login_failed' and i['metadata']}
ok('Audit: SSO-Gruende', {'sso_no_account', 'sso_email_unverified', 'sso_state_invalid', 'sso_not_in_required_group', 'sso_domain_not_allowed', 'sso_no_email'} <= reasons, str(reasons))
st, d = o.post('audit-logs', {'limit': 50, 'event': 'sso.'}); ev = {i['event'] for i in d['data']['items']}; ok('Audit: Anbieter angelegt/geaendert', {'sso.provider_created', 'sso.provider_updated'} <= ev, str(ev))
raw = json.dumps(d); ok('Audit enthaelt kein Client-Secret', 'test-secret' not in raw)
# aufraeumen
o.post('sso/providers/delete', {'id': pid})
q("delete from users where email in ('neu@example.org','info@example.org','grp@example.org')"); q("delete from groups where is_external=true or name in ('Controlling','Finanz')")
q("delete from auth_accounts where provider_user_id like 'u-%'"); sh(DC + 'redis redis-cli flushall')
print('ALLES OK')
