#!/usr/bin/env python3
"""Smoke test for the subject access report (GDPR Art. 15): rights, rank, deleted accounts, content, headers, API keys, audit, throttlingung."""
import json, subprocess, sys, time, urllib.request, urllib.error, http.cookiejar
B = 'http://localhost:3000/api/'
DC = 'docker compose -f dev/docker-compose.libredoc.yml exec -T '
class S:
    def __init__(s, key=None):
        s.cj = http.cookiejar.CookieJar(); s.o = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.cj)); s.key = key; s.headers = {}; s.raw = b''
    def post(s, p, b=None):
        h = {'content-type': 'application/json'}
        if s.key: h['authorization'] = 'Bearer ' + s.key
        r = urllib.request.Request(B + p, data=json.dumps(b or {}).encode(), headers=h)
        try:
            x = s.o.open(r); s.headers = {k.lower(): v for k, v in x.headers.items()}; s.raw = x.read(); return x.status, json.loads(s.raw or b'null')
        except urllib.error.HTTPError as e:
            s.headers = {k.lower(): v for k, v in e.headers.items()}; s.raw = e.read()
            try: return e.code, json.loads(s.raw or b'null')
            except Exception: return e.code, s.raw
def ok(n, c, x=''):
    print(('OK   ' if c else 'FAIL ') + n, '' if c else x)
    if not c: sys.exit(1)
sh = lambda c: subprocess.run(c, shell=True, capture_output=True, text=True).stdout.strip()
q = lambda s: sh(DC + 'db psql -U libredoc -d libredoc -Atc "' + s + '"')
EMAILS = "('bericht@sr.test','weg@sr.test')"
def cleanup():
    q(f"update pages set creator_id=(select id from users where email='admin@example.org') where creator_id in (select id from users where email in {EMAILS})")
    q(f"delete from audit where resource_id in (select id from users where email in {EMAILS})")
    q(f"delete from users where email in {EMAILS} or name='Deleted user'")
sh(DC + 'redis redis-cli flushall'); time.sleep(1)
cleanup()
o = S(); st, d = o.post('auth/login', {'email': 'admin@example.org', 'password': 'Testpasswort-123!'}); ok('owner sign-in', st == 200)
def invite(email, name):
    o.post('workspace/invites/create', {'emails': [email], 'role': 'member', 'groupIds': []})
    iid = q(f"select id from workspace_invitations where email='{email}'"); tok = q(f"select token from workspace_invitations where email='{email}'")
    c = S(); c.post('workspace/invites/accept', {'invitationId': iid, 'name': name, 'password': 'passwort-zwoelf-12', 'token': tok}); c.post('auth/login', {'email': email, 'password': 'passwort-zwoelf-12'})
    return c, q(f"select id from users where email='{email}'")
subj, sid = invite('bericht@sr.test', 'Berta Bericht'); gone, gid = invite('weg@sr.test', 'Gustav Weg')
adminid = q("select id from users where email='admin@example.org'")
h = S(); st, d = h.post('auth/login', {'email': 'h@example.org', 'password': '123456789012'}); ok('Helper sign-in (right members)', st == 200)
hid = q("select id from users where email='h@example.org'")

# content assigned to the person (the title must never appear in the report)
pid = q("select id from pages where deleted_at is null and title is not null and title<>'' limit 1"); ptitle = q(f"select title from pages where id='{pid}'")
q(f"update pages set creator_id='{sid}' where id='{pid}'")
q(f"update users set locale='de-DE' where id='{sid}'")
pw = q(f"select password from users where id='{sid}'"); ok('test has a password hash to search for', pw.startswith('$'), pw[:10])

# --- rights
st, d = subj.post('privacy/subject-report', {'userId': sid}); ok('member without right: 403', st == 403, str((st, d))[:100])
n0 = q("select count(*) from audit where event='user.privacy_report_created'")
st, d = S().post('privacy/subject-report', {'userId': sid}); ok('without sign-in: 401', st == 401)
st, d = h.post('privacy/subject-report', {'userId': adminid}); ok('Helper not for owner (403)', st == 403, str((st, d))[:100])
st, d = h.post('privacy/subject-report', {'userId': hid}); ok('Helper not for themselves (403)', st == 403, str((st, d))[:100])
st, d = o.post('privacy/subject-report', {'userId': 'kein-uuid'}); ok('invalid ID: 400', st == 400)
st, d = o.post('privacy/subject-report', {'userId': '00000000-0000-4000-8000-000000000000'}); ok('unknown ID: 404', st == 404)
st, d = o.post('privacy/subject-report', {}); ok('without ID: 400', st == 400)
ok('no audit entry on refusal', q("select count(*) from audit where event='user.privacy_report_created'") == n0)

# --- report
st, d = h.post('privacy/subject-report', {'userId': sid}); ok('Helper creates report', st == 200, str((st, d))[:150]); r = d['data'] if 'data' in d else d
raw = h.raw.decode()
ok('header: do not cache', 'no-store' in h.headers.get('cache-control', ''), str(h.headers))
ok('account: name, email, status, 2FA', r['account']['email'] == 'bericht@sr.test' and r['account']['name'] == 'Berta Bericht' and r['account']['status'] == 'active' and r['account']['twoFactorEnabled'] is False, str(r['account']))
ok('session with IP and browser included', r['sessions']['count'] >= 1 and 'ipAddress' in r['sessions']['items'][0], str(r['sessions'])[:200])
ok('page as reference without title', any(i['id'] == pid for i in r['content']['pages']['items']) and ptitle not in raw, ptitle)
ok('password hash is not in the report', pw not in raw and '$argon2' not in raw and '"password"' not in raw)
ok('no secret field (secret, token, backup) in the report', not any(w in json.dumps({k: v for k, v in r.items() if k != 'notes'}).lower() for w in ('secret', 'backupcodes', 'refreshtoken', 'token')))
ok('scope notes included', len(r['notes']) >= 3)
ok('audit: retrieval logged (who, whom)', q(f"select count(*) from audit where event='user.privacy_report_created' and resource_id='{sid}' and metadata->>'requestedBy'='{hid}'") == '1')
ok('audit without report content (no email, no name)', q("select count(*) from audit where event='user.privacy_report_created' and (metadata::text like '%sr.test%' or changes::text like '%sr.test%' or metadata::text like '%Berta%')") == '0')
st, d = o.post('privacy/subject-report', {'userId': sid}); r2 = d['data']
ok('own audit entry in a later report (as data subject)', any(a['event'] == 'user.privacy_report_created' and a['role'] == 'subject' and a['ipAddress'] is None for a in r2['audit']['items']), str(r2['audit'])[:300])
ok('audit entries without change details', all(set(a) == {'id', 'event', 'at', 'role', 'resourceType', 'resourceId', 'spaceId', 'ipAddress', 'userAgent'} for a in r2['audit']['items']))

# --- deactivated yes, deleted no
st, d = o.post('workspace/members/deactivate', {'userId': sid}); ok('deactivate account', st == 200, str((st, d))[:100])
st, d = h.post('privacy/subject-report', {'userId': sid}); ok('deactivated account: report possible', st == 200 and d['data']['account']['status'] == 'deactivated', str((st, d))[:150])
st, d = o.post('workspace/members/delete', {'userId': gid}); ok('delete account', st == 200, str((st, d))[:100])
st, d = o.post('privacy/subject-report', {'userId': gid}); ok('deleted account: 404', st == 404, str((st, d))[:100])

# --- API keys
exp = time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(time.time() + 3600))
st, d = o.post('api-keys/create', {'name': 'sr-read', 'access': 'read', 'expiresAt': exp}); rkey = d['data']['token']; rkid = d['data']['apiKey']['id']
st, d = o.post('api-keys/create', {'name': 'sr-write', 'access': 'write', 'expiresAt': exp}); wkey = d['data']['token']; wkid = d['data']['apiKey']['id']
for name, k in (('Lese-Schluessel', rkey), ('Schreib-Schluessel', wkey)):
    st, d = S(k).post('privacy/subject-report', {'userId': sid}); ok(f'{name} refused', st in (401, 403), str((st, d))[:100])
for k in (rkid, wkid): o.post('api-keys/revoke', {'apiKeyId': k})

# --- throttling (10 per minute and person; so far the Helper has used 2)
codes = [h.post('privacy/subject-report', {'userId': sid})[0] for _ in range(12)]
ok('throttling after 10 reports (429)', 429 in codes and codes[0] == 200, str(codes))
ok('throttled calls write no audit', int(q(f"select count(*) from audit where event='user.privacy_report_created' and metadata->>'requestedBy'='{hid}'")) <= 10)

cleanup()
print('ALL OK')
