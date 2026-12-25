#!/usr/bin/env python3
"""Smoke test for announcements (B7): rights, audiences, time window, archive, public retrieval, throttling, audit."""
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
def ok(n, c, x=''):
    print(('OK   ' if c else 'FAIL ') + n, '' if c else x)
    if not c: sys.exit(1)
sh = lambda c: subprocess.run(c, shell=True, capture_output=True, text=True).stdout.strip()
q = lambda s: sh(DC + 'db psql -U libredoc -d libredoc -Atc "' + s + '"')
clear = lambda: sh(DC + 'redis sh -c "redis-cli --scan --pattern \'throttle:*\' | xargs -r redis-cli del" >/dev/null')
sh(DC + 'redis redis-cli flushall'); time.sleep(1)
q("delete from announcements"); q("delete from users where email='plain@an.test'")
o = S(); st, d = o.post('auth/login', {'email': 'admin@example.org', 'password': 'Testpasswort-123!'}); ok('sign-in', st == 200)
o.post('workspace/invites/create', {'emails': ['plain@an.test'], 'role': 'member', 'groupIds': []})
iid = q("select id from workspace_invitations where email='plain@an.test'"); tok = q("select token from workspace_invitations where email='plain@an.test'")
m = S(); m.post('workspace/invites/accept', {'invitationId': iid, 'name': 'plain', 'password': 'passwort-zwoelf-12', 'token': tok}); m.post('auth/login', {'email': 'plain@an.test', 'password': 'passwort-zwoelf-12'})
pub = S()
st, d = o.post('workspace/entitlements'); ok('feature announcements reported', 'announcements' in d['data']['features'])

st, d = o.post('announcements/create', {'title': 'Nur Mitglieder', 'text': 'Intern', 'audience': 'members', 'color': 'blue'}); ok('create (members)', st == 200, str((st, d))[:200]); a_members = d['data']['id']
st, d = o.post('announcements/create', {'title': 'Fuer alle', 'text': 'Wartung <b>heute</b>\u0000 https://example.org', 'audience': 'everyone', 'color': 'yellow'}); ok('create (everyone)', st == 200); a_all = d['data']['id']
ok('text is stored as text only, control characters removed', q(f"select text_content from announcements where id='{a_all}'") == 'Wartung <b>heute</b> https://example.org')
st, d = o.post('announcements/create', {'title': 'Spaeter', 'startsAt': time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(time.time() + 86400))}); ok('create (scheduled)', st == 200); a_later = d['data']['id']
st, d = o.post('announcements/create', {'title': 'x', 'startsAt': '2027-01-02T00:00:00Z', 'endsAt': '2027-01-01T00:00:00Z'}); ok('end before start rejected (400)', st == 400)
for bad in [{'title': ''}, {'title': 'x', 'color': 'pink'}, {'title': 'x', 'audience': 'admins'}, {'title': 'x' * 201}, {'title': 'x', 'text': 'y' * 2001}, {'title': 'x', 'startsAt': 'gestern'}]:
    st, d = o.post('announcements/create', bad); ok(f'invalid input rejected: {list(bad.items())[-1][0]}', st == 400, str((st, d))[:120])

# visibility
st, d = o.post('announcements/current'); ids = {x['id'] for x in d['data']}; ok('signed in: sees both active ones, not the scheduled one', ids == {a_members, a_all}, str(ids))
st, d = m.post('announcements/current'); ok('member sees both active ones', {x['id'] for x in d['data']} == {a_members, a_all})
st, d = pub.post('announcements/public'); ids = [x['id'] for x in d['data']]; ok('without sign-in only audience "Everyone"', ids == [a_all], str(d)[:200])
ok('public response without author and admin fields', not ({'creatorId', 'lastUpdatedById', 'workspaceId', 'archivedAt', 'createdAt'} & set(d['data'][0])), str(d['data'][0].keys()))

# rights
for name, call in [('list', lambda c: c.post('announcements', {})), ('create', lambda c: c.post('announcements/create', {'title': 'x'})),
                   ('update', lambda c: c.post('announcements/update', {'announcementId': a_all, 'title': 'Hack'})),
                   ('archive', lambda c: c.post('announcements/archive', {'announcementId': a_all, 'archived': True})),
                   ('delete', lambda c: c.post('announcements/delete', {'announcementId': a_all}))]:
    st, d = call(m); ok(f'member may not: {name} (403)', st == 403, str((st, d))[:100])
st, d = pub.post('announcements', {}); ok('no list without sign-in (401)', st == 401)
st, d = pub.post('announcements/create', {'title': 'x'}); ok('no create without sign-in (401)', st == 401)
ok('nothing was changed', q(f"select title from announcements where id='{a_all}'") == 'Fuer alle')

# edit, time window, archive
st, d = o.post('announcements/update', {'announcementId': a_all, 'title': 'Fuer alle (neu)', 'endsAt': time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(time.time() + 3600))}); ok('edit', st == 200 and d['data']['title'] == 'Fuer alle (neu)', str(d)[:150])
q(f"update announcements set ends_at = now() - interval '1 minute' where id='{a_all}'")
st, d = pub.post('announcements/public'); ok('expired announcement disappears', d['data'] == [], str(d))
st, d = o.post('announcements/archive', {'announcementId': a_members, 'archived': True}); ok('archive', st == 200)
st, d = o.post('announcements/current'); ok('archived no longer visible', a_members not in {x['id'] for x in d['data']})
st, d = o.post('announcements', {'archived': True}); ok('archive list shows it', a_members in {x['id'] for x in d['data']} and d['data'][0].get('creatorName'), str(d)[:200])
st, d = o.post('announcements/archive', {'announcementId': a_members, 'archived': False}); ok('restore', st == 200)
st, d = o.post('announcements/update', {'announcementId': '00000000-0000-4000-8000-000000000000', 'title': 'x'}); ok('unknown ID 404', st == 404)

# other workspace (scoping): announcement with a foreign workspace_id must not be editable
q("insert into workspaces (id, name, hostname) values ('00000000-0000-7000-8000-0000000000aa','Fremd','fremd') on conflict do nothing")
q("insert into announcements (id, workspace_id, type, color, content, title, text_content) values ('00000000-0000-7000-8000-0000000000bb','00000000-0000-7000-8000-0000000000aa','banner','blue','{}','Fremd','x') on conflict do nothing")
st, d = o.post('announcements/update', {'announcementId': '00000000-0000-7000-8000-0000000000bb', 'title': 'gehackt'}); ok('foreign workspace: not editable (404)', st == 404, str((st, d))[:100])
st, d = o.post('announcements/delete', {'announcementId': '00000000-0000-7000-8000-0000000000bb'}); ok('foreign workspace: not deletable (404)', st == 404)
q("delete from workspaces where id='00000000-0000-7000-8000-0000000000aa'")

# Audit
ev = q("select event from audit where resource_type='announcement'").split('\n')
ok('audit: created, updated, archived, unarchived', {'announcement.created', 'announcement.updated', 'announcement.archived', 'announcement.unarchived'} <= set(ev), str(ev))
st, d = o.post('announcements/delete', {'announcementId': a_later}); ok('delete', st == 200)
ok('audit: deleted', 'announcement.deleted' in q("select event from audit where resource_type='announcement'").split('\n'))

# throttling of public retrieval
clear(); codes = [S().post('announcements/public')[0] for _ in range(125)]
ok('public retrieval is limited (429 after 120/min)', codes.count(200) == 120 and 429 in codes, str((codes.count(200), codes.count(429))))
clear()

# API key with write access may not manage
exp = time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(time.time() + 3600))
st, d = o.post('api-keys/create', {'name': 'an-test', 'access': 'write', 'expiresAt': exp}); key = d['data']['token']; kid = d['data']['apiKey']['id']
r = urllib.request.Request(B + 'announcements/create', data=json.dumps({'title': 'per Schluessel'}).encode(), headers={'content-type': 'application/json', 'authorization': 'Bearer ' + key})
try: urllib.request.urlopen(r); code = 200
except urllib.error.HTTPError as e: code = e.code
ok('API key may not create an announcement (403)', code == 403, str(code))
o.post('api-keys/revoke', {'apiKeyId': kid})

q("delete from announcements"); q("delete from users where email='plain@an.test'")
print('ALL OK')
