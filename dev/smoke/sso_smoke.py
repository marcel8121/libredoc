#!/usr/bin/env python3
"""Smoke test for OIDC sign-in against dev/smoke/mock-oidc.mjs (see dev/smoke/README.md)."""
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
        """Follows the redirect chain like a browser and returns the target address."""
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
    ok('http issuer is forbidden by default (400)', st == 400 and 'https' in str(d), str((st, d)))
    print('ALL OK (default)'); sys.exit(0)

st, d = o.post('sso/providers/create', {**base, 'issuer': 'ftp://x'}); ok('ftp issuer rejected', st == 400, str((st, d)))
st, d = o.post('sso/providers/create', {**base, 'issuer': 'file:///etc/passwd'}); ok('file issuer rejected', st == 400)
st, d = o.post('sso/providers/create', {**base, 'scopes': 'groups'}); ok('provider created', st == 200, str((st, d))); pid = d['data']['id']
ok('callback URL given', d['data']['callbackUrl'].endswith(f'/api/sso/{pid}/callback'))
raw = q(f"select oidc_client_secret from auth_providers where id='{pid}'")
ok('client secret encrypted in DB', raw.startswith('lr1:') and 'test-secret' not in raw)
st, d = o.post('sso/providers'); ok('list without secret', 'test-secret' not in json.dumps(d) and d['data']['items'][0]['scopes'] == 'openid email profile groups')
st, d = o.post('sso/providers/update', {'id': pid, 'issuer': 'https://evil.example.org'}); ok('issuer change without secret rejected (400)', st == 400 and 'client secret' in str(d), str((st, d)))
public = S().post('workspace/public')[1]; ok('public provider list without secret/issuer', 'test-secret' not in json.dumps(public))

# --- no account, sign-in not allowed
user(email='neu@example.org', sub='u-neu', name='Neu Person')
a = S(); t = a.browser_login(pid)
ok('without account and without sign-up: error', t.startswith('/login?ssoError=') and 'authToken' not in a.names(), t)
ok('no account was created', q("select count(*) from users where email='neu@example.org'") == '0')

# --- sign-up allowed
o.post('sso/providers/update', {'id': pid, 'allowSignup': True})
a = S(); t = a.browser_login(pid, redirect='/s/general')
ok('new account via SSO, redirect to target', t == '/s/general' and 'authToken' in a.names(), t)
st, d = a.post('users/me'); ok('session valid, name/email from provider', d['data']['user']['email'] == 'neu@example.org' and d['data']['user']['name'] == 'Neu Person', str(d)[:200])
ok('email marked as verified, random password', q("select email_verified_at is not null and has_generated_password from users where email='neu@example.org'") == 't')
ok('link saved', q("select count(*) from auth_accounts where provider_user_id='u-neu'") == '1')
a2 = S(); t = a2.browser_login(pid)
ok('second login with same identifier uses the same account', 'authToken' in a2.names() and q("select count(*) from users where email='neu@example.org'") == '1', t)
# local password login for a pure SSO account is impossible (random password)
st, _ = S().post('auth/login', {'email': 'neu@example.org', 'password': 'irgendwas-12345'}); ok('no local login with unknown passwort', st == 401)

# --- open redirect
user(email='neu@example.org', sub='u-neu')
for bad in ['//evil.example', 'https://evil.example', '/\\evil']:
    a = S(); t = a.browser_login(pid, redirect=bad)
    ok(f'open redirect prevented ({bad})', t == '/home', t)

# --- linking existing accounts only with verified email
user(email='h@example.org', sub='u-h', email_verified=False, name='H')
a = S(); t = a.browser_login(pid)
ok('existing email, not verified: rejected (no account takeover)', t.startswith('/login?ssoError=') and 'authToken' not in a.names(), t)
user(email='h@example.org', sub='u-h', email_verified=True, name='H')
a = S(); t = a.browser_login(pid)
ok('verified email: account linked', 'authToken' in a.names(), t)
ok('...with the existing account', q("select count(*) from users where email='h@example.org'") == '1')

# --- tampering
user(email='neu@example.org', sub='u-neu')
mock('/_tamper', {'state': True}); a = S(); t = a.browser_login(pid)
ok('wrong state rejected', t.startswith('/login?ssoError=') and 'authToken' not in a.names(), t)
user(email='neu@example.org', sub='u-neu'); mock('/_tamper', {'nonce': True}); a = S(); t = a.browser_login(pid)
ok('wrong nonce rejected', t.startswith('/login?ssoError=') and 'authToken' not in a.names(), t)
user(email='neu@example.org', sub='u-neu'); mock('/_tamper', {'iss': True}); a = S(); t = a.browser_login(pid)
ok('wrong issuer in ID token rejected', t.startswith('/login?ssoError=') and 'authToken' not in a.names(), t)
mock('/_tamper', {})
st, _, h = S().req('GET', f'{B}/api/sso/{pid}/callback?code=abc&state=xyz'); ok('callback without state cookie rejected', st == 302 and 'ssoError' in h['Location'])
a = S(); st, _, h = a.req('GET', f'{B}/api/sso/{pid}/login'); loc = h['Location']
ok('authorisation URL contains PKCE S256, state, nonce, scope incl. groups', all(x in loc for x in ['code_challenge_method=S256', 'state=', 'nonce=', 'groups']), loc)
ok('state cookie is httpOnly and encrypted', any(c.name == 'libredocSsoState' and c.has_nonstandard_attr('HttpOnly') for c in a.cj) and 'codeVerifier' not in str(h))

# --- minimal ID token: profile comes from UserInfo
user(email='info@example.org', sub='u-info', name='Via Userinfo'); mock('/_tamper', {'minimalIdToken': True})
a = S(); t = a.browser_login(pid)
ok('email/name loaded from UserInfo', 'authToken' in a.names() and q("select name from users where email='info@example.org'") == 'Via Userinfo', t)
mock('/_tamper', {})
user(email='x', sub='u-noemail', name='Ohne'); S().req('POST', MOCK + '/_user', {'sub': 'u-noemail', 'name': 'Ohne', 'omitEmail': True, 'groups': []})
a = S(); t = a.browser_login(pid); ok('without email no account', t.startswith('/login?ssoError=') and 'authToken' not in a.names(), t)

# --- groups
st, d = o.post('groups/create', {'name': 'Controlling', 'description': 'manuell'}); gid = d['data']['id']
st, d = o.post('groups/create', {'name': 'Finanz', 'description': 'von Hand (Namenskollision)'})
o.post('sso/providers/update', {'id': pid, 'groupClaim': 'groups', 'groups': {'sync': True, 'createGroups': True, 'prefix': 'LibreDoc-', 'mappings': [{'ldapGroup': 'Domain Admins', 'groupId': gid}]}})
user(email='grp@example.org', sub='u-grp', name='Grp Person', groups=['LibreDoc-Finanz', 'LibreDoc-Recht', 'Domain Admins', 'Irgendwas'])
a = S(); t = a.browser_login(pid); ok('login with groups', 'authToken' in a.names(), t)
uid = a.post('users/me')[1]['data']['user']['id']
grp = q(f"select g.name||':'||g.is_external from group_users gu join groups g on g.id=gu.group_id where gu.user_id='{uid}' order by 1").split('\n')
print('   groups:', grp)
ok('mapping (Controlling) + created (Recht, without prefix)', 'Controlling:false' in grp and 'Recht:true' in grp, str(grp))
ok('name collision "Finanz" not taken over', 'Finanz:false' not in grp and 'Finanz:true' not in grp, str(grp))
ok('group without prefix not created', not any(x.startswith('Irgendwas') for x in grp))
user(email='grp@example.org', sub='u-grp', name='Grp Person', groups=['LibreDoc-Finanz'])
a = S(); a.browser_login(pid)
grp = q(f"select g.name||':'||g.is_external from group_users gu join groups g on g.id=gu.group_id where gu.user_id='{uid}' order by 1").split('\n')
ok('lost groups removed, others stay (default group)', 'Recht:true' not in grp and 'Controlling:false' not in grp and any(x.startswith('Everyone') for x in grp), str(grp))
# groups from UserInfo when not in the ID token
user(email='grp@example.org', sub='u-grp', name='Grp Person', groups=['LibreDoc-Recht']); mock('/_tamper', {'noGroupsInIdToken': True})
a = S(); a.browser_login(pid)
ok('groups loaded from UserInfo', q(f"select count(*) from group_users gu join groups g on g.id=gu.group_id where gu.user_id='{uid}' and g.name='Recht'") == '1')
mock('/_tamper', {})

# --- required group
o.post('sso/providers/update', {'id': pid, 'groups': {'requiredGroup': 'LibreDoc-Users'}})
user(email='grp@example.org', sub='u-grp', groups=['LibreDoc-Finanz'])
a = S(); t = a.browser_login(pid); ok('not in required group: rejected', t.startswith('/login?ssoError=') and 'authToken' not in a.names(), t)
user(email='grp@example.org', sub='u-grp', groups=['LibreDoc-Users'])
a = S(); t = a.browser_login(pid); ok('in required group: allowed', 'authToken' in a.names(), t)
o.post('sso/providers/update', {'id': pid, 'groups': {'requiredGroup': ''}})

# --- workspace domain restriction
st, d = o.post('workspace/update', {'emailDomains': ['example.org']}); ok('domain restriction set', st == 200, str((st, d))[:150])
user(email='fremd@evil.test', sub='u-evil', name='Fremd')
a = S(); t = a.browser_login(pid); ok('foreign email domain rejected', t.startswith('/login?ssoError=') and 'authToken' not in a.names() and q("select count(*) from users where email='fremd@evil.test'") == '0', t)
o.post('workspace/update', {'emailDomains': []})

# --- account deactivated
q("update users set deactivated_at=now() where email='neu@example.org'")
user(email='neu@example.org', sub='u-neu'); a = S(); t = a.browser_login(pid)
ok('deactivated account cannot sign in via SSO', t.startswith('/login?ssoError=') and 'authToken' not in a.names(), t)
q("update users set deactivated_at=null where email='neu@example.org'")

# --- link/unlink in profile
h = S(); h.post('auth/login', {'email': 'h@example.org', 'password': '123456789012'})
st, d = h.post('sso/accounts'); ok('linked accounts (h)', st == 200 and len(d['data']['items']) == 1, str(d))
st, d = h.post('sso/accounts/unlink', {'id': pid}); ok('unlink allowed (h has own password)', st == 200, str((st, d)))
user(email='h@example.org', sub='u-h-neu', email_verified=True, name='H')
t = h.browser_login(pid, mode='link'); ok('link in profile', t.endswith('ssoLinked=1'), t)
user(email='neu@example.org', sub='u-h-neu', name='N'); n = S(); n.post('auth/login', {'email': EM, 'password': PW})
t = n.browser_login(pid, mode='link'); ok('same identifier cannot belong to two accounts', 'ssoError' in t, t)
st, d = S().post('sso/accounts'); ok('linked accounts only when signed in', st == 401)
sso_only = S(); user(email='neu@example.org', sub='u-neu'); sso_only.browser_login(pid)
st, d = sso_only.post('sso/accounts/unlink', {'id': pid}); ok('pure SSO account may not lock itself out (set password)', st == 400, str((st, d)))

# --- rights
st, d = h.post('sso/providers'); ok('without settings right no provider list (403)', st == 403)
st, d = h.post('sso/providers/create', base); ok('without settings right no creation (403)', st == 403)

# --- enforce SSO
st, d = o.post('workspace/update', {'enforceSso': True}); ok('enforce SSO', st == 200, str((st, d))[:120])
st, d = S().post('auth/login', {'email': EM, 'password': PW}); ok('password login blocked', st == 400 and 'enforced' in str(d), str((st, d)))
user(email='neu@example.org', sub='u-neu'); a = S(); t = a.browser_login(pid); ok('SSO login still works', 'authToken' in a.names(), t)
a.post('workspace/update', {'enforceSso': False})
q("update workspaces set enforce_sso=false")

# --- audit
o = S(); o.post('auth/login', {'email': EM, 'password': PW}); time.sleep(1)
st, d = o.post('audit-logs', {'limit': 200, 'event': 'user.'}); reasons = {i['metadata'].get('reason') for i in d['data']['items'] if i['event'] == 'user.login_failed' and i['metadata']}
ok('audit: SSO reasons', {'sso_no_account', 'sso_email_unverified', 'sso_state_invalid', 'sso_not_in_required_group', 'sso_domain_not_allowed', 'sso_no_email'} <= reasons, str(reasons))
st, d = o.post('audit-logs', {'limit': 50, 'event': 'sso.'}); ev = {i['event'] for i in d['data']['items']}; ok('audit: provider created/updated', {'sso.provider_created', 'sso.provider_updated'} <= ev, str(ev))
raw = json.dumps(d); ok('audit contains no client secret', 'test-secret' not in raw)
# clean up
o.post('sso/providers/delete', {'id': pid})
q("delete from users where email in ('neu@example.org','info@example.org','grp@example.org')"); q("delete from groups where is_external=true or name in ('Controlling','Finanz')")
q("delete from auth_accounts where provider_user_id like 'u-%'"); sh(DC + 'redis redis-cli flushall')
print('ALL OK')
