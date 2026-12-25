#!/usr/bin/env python3
"""Smoke test for session rules (BSI ORP.4): idle timeout, banner fetch does not count, admin ends sessions, lifetime."""
import json, subprocess, sys, time, urllib.request, urllib.error, http.cookiejar
B = 'http://localhost:3000/api/'
DC = 'docker compose -f dev/docker-compose.libredoc.yml exec -T '
class S:
    def __init__(s): s.cj = http.cookiejar.CookieJar(); s.o = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.cj))
    def post(s, p, b=None):
        r = urllib.request.Request(B + p, data=json.dumps(b or {}).encode(), headers={'content-type': 'application/json'})
        try: x = s.o.open(r); return x.status, json.loads(x.read() or b'null')
        except urllib.error.HTTPError as e:
            raw = e.read()
            try: return e.code, json.loads(raw or b'null')
            except Exception: return e.code, raw
    def cookie(s, name): return next((c for c in s.cj if c.name == name), None)
def ok(n, c, x=''):
    print(('OK   ' if c else 'FAIL ') + n, '' if c else x)
    if not c: sys.exit(1)
sh = lambda c: subprocess.run(c, shell=True, capture_output=True, text=True).stdout.strip()
q = lambda s: sh(DC + 'db psql -U libredoc -d libredoc -Atc "' + s + '"')
sh(DC + 'redis redis-cli flushall'); time.sleep(1)
q("delete from users where email in ('sess1@se.test','sess2@se.test','sess3@se.test','sess4@se.test')")

o = S(); st, d = o.post('auth/login', {'email': 'admin@example.org', 'password': 'Testpasswort-123!'}); ok('owner sign-in', st == 200)
def invite(email, name, role='member'):
    o.post('workspace/invites/create', {'emails': [email], 'role': role, 'groupIds': []})
    iid = q(f"select id from workspace_invitations where email='{email}'"); tok = q(f"select token from workspace_invitations where email='{email}'")
    c = S(); c.post('workspace/invites/accept', {'invitationId': iid, 'name': name, 'password': 'passwort-zwoelf-12', 'token': tok}); c.post('auth/login', {'email': email, 'password': 'passwort-zwoelf-12'})
    return c, q(f"select id from users where email='{email}'")
m1, m1id = invite('sess1@se.test', 'sess1'); m2, m2id = invite('sess2@se.test', 'sess2')
sid = lambda uid: q(f"select id from user_sessions where user_id='{uid}' and revoked_at is null order by created_at desc limit 1")

# --- lifetime
exp = q(f"select extract(epoch from (expires_at - created_at))/86400 from user_sessions where user_id='{m1id}' order by created_at desc limit 1")
ok('absolute session lifetime 14 days (default)', abs(float(exp) - 14) < 0.1, exp)
ck = m1.cookie('authToken'); ok('cookie expires after 14 days', ck and abs((ck.expires - time.time()) / 86400 - 14) < 0.1, str(ck and (ck.expires - time.time()) / 86400))

# --- idle
s1 = sid(m1id)
st, d = m1.post('users/me'); ok('fresh session is valid', st == 200)
q(f"update user_sessions set last_active_at = now() - interval '7 hours' where id='{s1}'")
st, d = m1.post('users/me'); ok('after 7 hours of rest (under 8 h) still valid', st == 200)
q(f"update user_sessions set last_active_at = now() - interval '9 hours' where id='{s1}'")
st, d = m1.post('users/me'); ok('after 9 hours of rest: signed out (401)', st == 401, str((st, d))[:100])
ok('session was revoked', q(f"select revoked_at is not null from user_sessions where id='{s1}'") == 't')
st, d = m1.post('users/me'); ok('401 afterwards too', st == 401)
st, d = m1.post('auth/login', {'email': 'sess1@se.test', 'password': 'passwort-zwoelf-12'}); ok('signing in again works', st == 200)

# --- banner fetch does not count as activity
s1 = sid(m1id)
q(f"update user_sessions set last_active_at = now() - interval '7 hours' where id='{s1}'"); sh(DC + f'redis redis-cli del session:activity:{s1}')
before = q(f"select last_active_at from user_sessions where id='{s1}'")
st, d = m1.post('announcements/current'); time.sleep(1.5)
ok('banner fetch is allowed', st == 200)
ok('...but does not count as activity', q(f"select last_active_at from user_sessions where id='{s1}'") == before)
st, d = m1.post('users/me'); time.sleep(1.5)
ok('real request sets the activity', q(f"select last_active_at from user_sessions where id='{s1}'") != before)

# --- admin ends sessions
st, d = o.post('session-admin/revoke-user', {'userId': m1id}); ok('owner ends the person\'s sessions', st == 200 and d['data']['revoked'] >= 1, str((st, d)))
st, d = m1.post('users/me'); ok('person is signed out (401)', st == 401)
ok('all sessions revoked', q(f"select count(*) from user_sessions where user_id='{m1id}' and revoked_at is null") == '0')
st, d = m2.post('session-admin/revoke-user', {'userId': m1id}); ok('member without right is refused (403)', st == 403, str((st, d))[:100])
st, d = o.post('session-admin/revoke-user', {'userId': q("select id from users where email='admin@example.org'")}); ok('not for oneself (403)', st == 403, str((st, d))[:100])
st, d = o.post('session-admin/revoke-user', {'userId': 'kein-uuid'}); ok('invalid ID (400)', st == 400)
st, d = S().post('session-admin/revoke-user', {'userId': m1id}); ok('without sign-in (401)', st == 401)
# admin role may not end the owner's sessions
a, aid = invite('sess3@se.test', 'sess3', 'admin')
st, d = a.post('session-admin/revoke-user', {'userId': q("select id from users where email='admin@example.org'")}); ok('admin may not end owner sessions (403)', st == 403, str((st, d))[:100])
st, d = a.post('session-admin/revoke-user', {'userId': m2id}); ok('admin may end member sessions', st == 200)
st, d = m2.post('users/me'); ok('member signed out', st == 401)
# API key may not do this
exp = time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(time.time() + 3600))
st, d = o.post('api-keys/create', {'name': 'se', 'access': 'write', 'expiresAt': exp}); key = d['data']['token']; kid = d['data']['apiKey']['id']
r = urllib.request.Request(B + 'session-admin/revoke-user', data=json.dumps({'userId': m1id}).encode(), headers={'content-type': 'application/json', 'authorization': 'Bearer ' + key})
try: urllib.request.urlopen(r); code = 200
except urllib.error.HTTPError as e: code = e.code
ok('API key may not end sessions (403)', code == 403, str(code)); o.post('api-keys/revoke', {'apiKeyId': kid})
ev = q("select metadata::text from audit where event='user.sessions_revoked'")
ok('audit: user.sessions_revoked with actor', 'revokedBy' in ev, ev[:200])

# --- deactivation ends sessions immediately (core, regression test)
m4, m4id = invite('sess4@se.test', 'sess4')
st, d = m4.post('users/me'); ok('person with session', st == 200)
st, d = o.post('workspace/members/deactivate', {'userId': m4id}); ok('account deactivated', st == 200, str((st, d))[:150])
st, d = m4.post('users/me'); ok('deactivated person is signed out immediately (401)', st == 401, str(st))
st, d = S().post('auth/login', {'email': 'sess4@se.test', 'password': 'passwort-zwoelf-12'}); ok('deactivated person cannot sign in', st in (400, 401, 403), str(st))
q("delete from users where email in ('sess1@se.test','sess2@se.test','sess3@se.test','sess4@se.test')")
print('ALL OK')
