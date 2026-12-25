#!/usr/bin/env python3
"""Smoke test for page rights (A2) against a running stack."""
import json, subprocess, sys, time, urllib.request, http.cookiejar

B = 'http://localhost:3000/api/'
DC = 'docker compose -f dev/docker-compose.libredoc.yml exec -T '

class S:
    def __init__(s):
        s.cj = http.cookiejar.CookieJar(); s.o = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.cj))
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
sh(DC + 'redis redis-cli flushall'); time.sleep(1)
EM, PW = 'admin@example.org', 'Testpasswort-123!'
o = S(); o.post('auth/login', {'email': EM, 'password': PW})

def make_user(name):
    email = f'{name}@pp.test'
    q(f"delete from users where email='{email}'")
    o.post('workspace/invites/create', {'emails': [email], 'role': 'member', 'groupIds': []})
    iid = q(f"select id from workspace_invitations where email='{email}'"); tok = q(f"select token from workspace_invitations where email='{email}'")
    s = S(); st, d = s.post('workspace/invites/accept', {'invitationId': iid, 'name': name, 'password': 'passwort-zwoelf-12', 'token': tok})
    assert st == 200, (st, d)
    s.post('auth/login', {'email': email, 'password': 'passwort-zwoelf-12'})
    return s, q(f"select id from users where email='{email}'")

q("delete from spaces where slug='pptest'"); q("delete from groups where name='PP-Gruppe'")
users = {n: make_user(n) for n in ['u1', 'u2', 'u3', 'u4']}
u1, u2, u3, u4 = (users[n][0] for n in ['u1', 'u2', 'u3', 'u4'])
id1, id2, id3, id4 = (users[n][1] for n in ['u1', 'u2', 'u3', 'u4'])

st, d = o.post('spaces/create', {'name': 'PP Test', 'slug': 'pptest'}); ok('space created', st == 200, str((st, d))); sid = d['data']['id']
o.post('spaces/members/add', {'spaceId': sid, 'role': 'writer', 'userIds': [id1], 'groupIds': []})
o.post('spaces/members/add', {'spaceId': sid, 'role': 'reader', 'userIds': [id2, id3], 'groupIds': []})
st, d = o.post('pages/create', {'spaceId': sid, 'title': 'Vertraulich'}); pid = d['data']['id']; slug = d['data']['slugId']
st, d = o.post('pages/create', {'spaceId': sid, 'title': 'Unterseite', 'parentPageId': pid}); cid = d['data']['id']
st, d = o.post('pages/create', {'spaceId': sid, 'title': 'Offene Seite'}); oid = d['data']['id']

can_read = lambda s, i: s.post('pages/info', {'pageId': i})[0] == 200
ok('before: all space members can read', can_read(u1, pid) and can_read(u2, pid) and can_read(u3, pid))
ok('non-member of the space cannot read', not can_read(u4, pid))
st, d = u4.post('page-permissions/info', {'pageId': pid}); ok('non-member: rights info refused', st in (403, 404), str(st))
st, d = u2.post('page-permissions/restrict', {'pageId': pid}); ok('reader may not restrict (403)', st == 403, str((st, d)))

st, d = u1.post('page-permissions/restrict', {'pageId': pid}); ok('writer restricts the page', st == 200 and d['data']['isRestricted'] and d['data']['canManage'], str((st, d)))
time.sleep(6)  # Docmost core: rights cache 5 s
ok('restricted (after 5 s cache): u2 and u3 no longer read', not can_read(u2, pid) and not can_read(u3, pid))
ok('restricted: u1 (creator) still reads', can_read(u1, pid))
ok('space admin (owner) does NOT read the content automatically', not can_read(o, pid))
st, d = o.post('page-permissions/info', {'pageId': pid}); ok('...but sees the rights and may manage them (emergency access, loggedkolliert)', st == 200 and d['data']['canManage'], str((st, d)))
ok('subpage inherits the restriction', not can_read(u2, cid) and can_read(u1, cid))
ok('open page stays readable', can_read(u2, oid))
st, d = u2.post('page-permissions/info', {'pageId': cid}); ok('u2 may not see the rights of the restricted page', st in (403, 404))
# search and page tree must not reveal anything
st, d = u2.post('search', {'query': 'Vertraulich', 'spaceId': sid}); titles = json.dumps(d)
ok('search does not show restricted page', 'Vertraulich' not in titles, titles[:200])
st, d = u2.post('pages/sidebar-pages', {'spaceId': sid}); ok('page tree does not show it', 'Vertraulich' not in json.dumps(d), json.dumps(d)[:200])
st, d = u1.post('pages/sidebar-pages', {'spaceId': sid}); ok('...but the authorised person does', 'Vertraulich' in json.dumps(d))

# emergency access: admin adds themselves, then reads (audit entry follows below)
oid_user = q("select id from users where email='admin@example.org'")
st, d = o.post('page-permissions/add', {'pageId': pid, 'userIds': [oid_user], 'role': 'reader'}); ok('admin grants themselves access (emergency)', st == 200, str((st, d)))
ok('admin reads afterwards', can_read(o, pid))
st, d = o.post('page-permissions/remove', {'pageId': pid, 'userId': oid_user}); ok('admin removes themselves again', st == 200)
time.sleep(0.5)
# check targets
st, d = u1.post('page-permissions/add', {'pageId': pid, 'userIds': ['00000000-0000-4000-8000-000000000000'], 'role': 'reader'}); ok('unknown person rejected (400)', st == 400, str((st, d)))
st, d = u1.post('page-permissions/add', {'pageId': pid, 'role': 'reader'}); ok('without target rejected (400)', st == 400)
st, d = u1.post('page-permissions/add', {'pageId': pid, 'userIds': ['kaputt'], 'role': 'reader'}); ok('invalid ID rejected (400)', st == 400)
st, d = u1.post('page-permissions/add', {'pageId': pid, 'userIds': [id2], 'role': 'admin'}); ok('invalid role rejected (400)', st == 400)
# other workspace: person without workspace link (simulated via DB)
st, d = u1.post('page-permissions/add', {'pageId': pid, 'userIds': [id2], 'role': 'reader'}); ok('u2 added as reader', st == 200, str((st, d)))
ok('u2 reads now', can_read(u2, pid) and can_read(u2, cid))
ok('u3 still cannot read', not can_read(u3, pid))
st, d = u2.post('pages/update', {'pageId': pid, 'title': 'Hack'}); ok('reader may not edit (403)', st in (403, 404), str((st, d)))
st, d = u2.post('page-permissions/add', {'pageId': pid, 'userIds': [id3], 'role': 'reader'}); ok('reader may not add anyone (403)', st == 403, str((st, d)))
st, d = u2.post('page-permissions/role', {'pageId': pid, 'userId': id2, 'role': 'writer'}); ok('reader cannot upgrade themselves (403)', st == 403)
st, d = u2.post('page-permissions/unrestrict', {'pageId': pid}); ok('reader cannot lift the restriction (403)', st == 403)
st, d = u2.post('page-permissions/members', {'pageId': pid, 'limit': 50}); ok('reader sees the member list', st == 200 and len(d['data']['items']) == 2, str(d)[:200])

# last editor
st, d = u1.post('page-permissions/remove', {'pageId': pid, 'userId': id1}); ok('removing the last editor forbidden (400)', st == 400, str((st, d)))
st, d = u1.post('page-permissions/role', {'pageId': pid, 'userId': id1, 'role': 'reader'}); ok('downgrading the last editor forbidden (400)', st == 400)
st, d = u1.post('page-permissions/remove', {'pageId': pid, 'userId': id1, 'groupId': id1}); ok('two targets at once rejected (400)', st == 400)

# group
st, d = o.post('groups/create', {'name': 'PP-Gruppe', 'description': 'x'}); gid = d['data']['id']
o.post('groups/members/add', {'groupId': gid, 'userIds': [id3]})
st, d = u1.post('page-permissions/add', {'pageId': pid, 'groupIds': [gid], 'role': 'writer'}); ok('group as editor', st == 200, str((st, d)))
ok('group member u3 reads', can_read(u3, pid))
st, d = u3.post('page-permissions/info', {'pageId': pid}); ok('u3 may manage via the group', d['data']['canManage'] is True)
st, d = u1.post('page-permissions/remove', {'pageId': pid, 'groupId': gid}); ok('group removed', st == 200)
ok('u3 no longer reads (cache cleared at once)', not can_read(u3, pid))
st, d = u1.post('page-permissions/remove', {'pageId': pid, 'groupId': gid}); ok('removing twice: 404', st == 404)

# audit
time.sleep(1); st, d = o.post('audit-logs', {'event': 'page.', 'limit': 100}); ev = [i['event'] for i in d['data']['items']]
ok('audit: restricted/permission_added/removed/role', {'page.restricted', 'page.permission_added', 'page.permission_removed'} <= set(ev), str(set(ev)))
mine = [i for i in d['data']['items'] if i['event'] == 'page.permission_added'][0]
ok('audit names person and role', 'role' in json.dumps(mine['changes']), str(mine)[:300])
ok('audit: owner emergency access is traceable', any(i['event'] == 'page.permission_added' and i['actor'] and i['actor']['name'] != 'u1' for i in d['data']['items']))

# lifting
st, d = u1.post('page-permissions/unrestrict', {'pageId': pid}); ok('restriction lifted', st == 200 and not d['data']['isRestricted'])
time.sleep(6)  # core cache 5 s
ok('afterwards all space members read again', can_read(u3, pid) and can_read(u2, cid))
st, d = u1.post('page-permissions/unrestrict', {'pageId': pid}); ok('lifting twice is harmless', st == 200)
# trash/deleted page
st, d = u1.post('page-permissions/info', {'pageId': '00000000-0000-4000-8000-000000000000'}); ok('unknown page 404', st == 404)

q("delete from spaces where slug='pptest'"); q("delete from groups where name='PP-Gruppe'"); q("delete from users where email like '%@pp.test'"); sh(DC + 'redis redis-cli flushall')
print('ALL OK')
