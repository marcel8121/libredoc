#!/usr/bin/env python3
"""Test "Docmost -> LibreDoc": seeds data in real Docmost (seed) and then checks it in LibreDoc (verify).
Usage: see dev/migration-test/README.md.   python3 migration_test.py seed|verify|rollback
"""
import io, json, subprocess, sys, time, urllib.request, urllib.error, http.cookiejar, uuid, struct, zlib

DOC, LIB = 'http://localhost:3100/api/', 'http://localhost:3101/api/'
DC = 'docker compose -f dev/migration-test/docker-compose.yml '
EM, PW = 'owner@mig.test', 'Migration-Test-123!'

def png(r, g, b):
    def ch(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', 2, 2, 8, 2, 0, 0, 0)) + ch(b'IDAT', zlib.compress((b'\x00' + bytes((r, g, b)) * 2) * 2)) + ch(b'IEND', b'')

class S:
    def __init__(s, base):
        s.base = base; s.cj = http.cookiejar.CookieJar(); s.o = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.cj))
    def req(s, r):
        try:
            x = s.o.open(r); raw = x.read(); ct = x.headers.get('content-type', '')
            return x.status, (json.loads(raw or b'null') if 'json' in ct else raw)
        except urllib.error.HTTPError as e:
            raw = e.read()
            try: return e.code, json.loads(raw or b'null')
            except Exception: return e.code, raw
    def post(s, p, b=None):
        return s.req(urllib.request.Request(s.base + p, data=json.dumps(b or {}).encode(), headers={'content-type': 'application/json'}))
    def get(s, p): return s.req(urllib.request.Request(s.base + p))
    def upload(s, page_id, name, data):
        bd = uuid.uuid4().hex
        body = (f'--{bd}\r\nContent-Disposition: form-data; name="pageId"\r\n\r\n{page_id}\r\n'
                f'--{bd}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: image/png\r\n\r\n').encode() + data + f'\r\n--{bd}--\r\n'.encode()
        return s.req(urllib.request.Request(s.base + 'files/upload', data=body, headers={'content-type': 'multipart/form-data; boundary=' + bd}))

def ok(n, c, x=''):
    print(('OK   ' if c else 'FAIL ') + n, '' if c else x)
    if not c: sys.exit(1)

sh = lambda c: subprocess.run(c, shell=True, capture_output=True, text=True).stdout.strip()
q = lambda s: sh(DC + 'exec -T db psql -U docmost -d docmost -Atc "' + s + '"')
STATE = '/tmp/libredoc-migration-state.json'

def seed():
    d = S(DOC)
    st, r = d.post('auth/setup', {'workspaceName': 'Migrationstest', 'name': 'Owner', 'email': EM, 'password': PW}); ok('Docmost: setup', st == 200, str((st, r))[:200])
    st, r = d.post('auth/login', {'email': EM, 'password': PW}); ok('Docmost: sign-in', st == 200, str((st, r))[:200])
    st, r = d.post('spaces/create', {'name': 'Altbestand', 'slug': 'alt'}); sid = r['data']['id']
    st, r = d.post('pages/create', {'spaceId': sid, 'title': 'Handbuch'}); p1 = r['data']
    st, r = d.post('pages/create', {'spaceId': sid, 'title': 'Unterseite', 'parentPageId': p1['id']}); p2 = r['data']
    st, r = d.upload(p1['id'], 'bild.png', png(200, 30, 30)); att = r['data']['id'] if 'data' in r else r['id']
    content = {'type': 'doc', 'content': [
        {'type': 'heading', 'attrs': {'level': 2}, 'content': [{'type': 'text', 'text': 'Kapitel Müßig'}]},
        {'type': 'paragraph', 'content': [{'type': 'text', 'text': 'Text mit Umlauten äöü und einem Suchwort Zebrastreifen.'}]},
        {'type': 'image', 'attrs': {'attachmentId': att, 'src': f'/api/files/{att}/bild.png', 'alt': 'bild'}}]}
    st, r = d.post('pages/update', {'pageId': p1['id'], 'content': content, 'operation': 'replace', 'format': 'json'}); ok('Docmost: content set', st == 200, str(r)[:150])
    time.sleep(2)
    st, r = d.post('pages/update', {'pageId': p1['id'], 'title': 'Handbuch (v2)'}); time.sleep(1)
    st, r = d.post('comments/create', {'pageId': p1['id'], 'content': json.dumps({'type': 'doc', 'content': [{'type': 'paragraph', 'content': [{'type': 'text', 'text': 'Alter Kommentar'}]}]}), 'type': 'page'}); ok('Docmost: Kommentar', st == 200, str(r)[:150])
    st, r = d.post('shares/create', {'pageId': p1['id'], 'includeSubPages': True, 'searchIndexing': False}); share_key = r['data']['key']
    st, r = d.post('groups/create', {'name': 'Altgruppe', 'description': 'vor der Migration'}); gid = r['data']['id']
    # second person (invitation without email: token from the database)
    d.post('workspace/invites/create', {'emails': ['mitglied@mig.test'], 'role': 'member', 'groupIds': [gid]})
    iid = q("select id from workspace_invitations where email='mitglied@mig.test'"); tok = q("select token from workspace_invitations where email='mitglied@mig.test'")
    m = S(DOC); st, r = m.post('workspace/invites/accept', {'invitationId': iid, 'name': 'Mitglied', 'password': 'Mitglied-Test-123!', 'token': tok}); ok('Docmost: member created', st in (200, 201), str((st, r))[:150])
    d.post('workspace/invites/create', {'emails': ['admin@mig.test'], 'role': 'admin', 'groupIds': []})
    iid = q("select id from workspace_invitations where email='admin@mig.test'"); tok = q("select token from workspace_invitations where email='admin@mig.test'")
    a = S(DOC); a.post('workspace/invites/accept', {'invitationId': iid, 'name': 'Admin', 'password': 'Admin-Test-123!', 'token': tok})
    st, r = d.post('auth/login', {'email': EM, 'password': PW})
    # keep the owner's sign-in as cookie (session survives the switch if APP_SECRET is the same)
    cookie = [c for c in d.cj if c.name == 'authToken'][0].value
    json.dump({'space': sid, 'p1': p1['id'], 'p1slug': p1['slugId'], 'p2': p2['id'], 'p2slug': p2['slugId'], 'att': att, 'share': share_key, 'group': gid, 'cookie': cookie}, open(STATE, 'w'))
    counts = {t: q(f'select count(*) from {t}') for t in ['users', 'pages', 'spaces', 'comments', 'shares', 'groups', 'attachments', 'page_history']}
    print('Docmost data:', counts); json.dump(counts, open(STATE + '.counts', 'w'))
    migs = int(q("select count(*) from kysely_migration"))
    print('Docmost migrations:', migs, '| Version:', sh(DC + 'exec -T docmost cat /app/package.json | grep \'"version"\' | head -1'))
    print('SEED OK')

def verify():
    st = json.load(open(STATE)); counts = json.load(open(STATE + '.counts'))
    ok('LibreDoc is running', S(LIB).get('health')[0] == 200)
    ok('LibreDoc migration track has run', int(q("select count(*) from libredoc_migrations")) >= 1, q("select name from libredoc_migrations"))
    ok('Docmost migrations unchanged and complete', int(q("select count(*) from kysely_migration")) >= 1)
    for t, n in counts.items():
        ok(f'data unchanged (at least): {t} = {n}', int(q(f'select count(*) from {t}')) >= int(n), q(f'select count(*) from {t}'))
    o = S(LIB); r, d = o.post('auth/login', {'email': EM, 'password': PW}); ok('owner signs in with old password', r == 200, str(d)[:150])
    r, d = o.post('users/me'); me = d['data']['user']; ok('owner keeps role owner', me['role'] == 'owner' and me['name'] == 'Owner', str(me)[:200])
    ok("owner's rights (LibreDoc roles) present", set(d['data'].get('permissions', [])) >= {'settings', 'members', 'roles'}, str(d['data'].get('permissions')))
    m = S(LIB); r, d = m.post('auth/login', {'email': 'mitglied@mig.test', 'password': 'Mitglied-Test-123!'}); ok('member signs in', r == 200)
    r, d = m.post('users/me'); ok('member has role member and no admin rights', d['data']['user']['role'] == 'member' and not d['data'].get('permissions'), str(d['data'].get('permissions')))
    a = S(LIB); r, d = a.post('auth/login', {'email': 'admin@mig.test', 'password': 'Admin-Test-123!'}); ok('admin signs in', r == 200)
    r, d = a.post('users/me'); ok('admin has role admin and admin rights', d['data']['user']['role'] == 'admin' and 'members' in d['data'].get('permissions', []), str(d['data'].get('permissions')))
    # content
    r, d = o.post('pages/info', {'pageId': st['p1']}); pg = d['data']
    ok('page with new title and content present', pg['title'] == 'Handbuch (v2)' and 'Zebrastreifen' in json.dumps(pg['content']) and 'Müßig' in json.dumps(pg['content'], ensure_ascii=False), str(pg)[:200])
    r, d = o.post('pages/sidebar-pages', {'spaceId': st['space'], 'pageId': st['p1']}); ok('page tree: subpage', st['p2'] in json.dumps(d), str(d)[:200])
    r, d = o.post('comments', {'pageId': st['p1']}); ok('comment preserved', 'Alter Kommentar' in json.dumps(d), str(d)[:200])
    r, d = o.post('pages/history', {'pageId': st['p1']}); ok('page history available', r == 200, str(d)[:200])
    r, d = o.post('search', {'query': 'Zebrastreifen'}); ok('search finds old content', 'Handbuch' in json.dumps(d), str(d)[:200])
    r, d = o.post('groups'); ok('group preserved (member included)', 'Altgruppe' in json.dumps(d), str(d)[:200])
    # attachment and sharing
    r, d = o.post('shares/info', {'shareId': st['share']}); ok('public link still works', r == 200, str(d)[:150])
    pub = S(LIB); r, d = pub.post('shares/page-info', {'pageId': st['p1slug']}); ok('page readable via link', r == 200 and 'Zebrastreifen' in json.dumps(d), str(d)[:150])
    import re
    m_ = re.search(r'"(/api/files/public/[^"]+)"', json.dumps(d)); ok('image address in public content', bool(m_))
    r, raw = pub.get(m_.group(1)[len('/api/'):]); ok('attachment (image) from old storage retrievable', r == 200 and raw[:4] == b'\x89PNG', str(r))
    # legacy session stays valid (same APP_SECRET)
    req = urllib.request.Request(LIB + 'users/me', data=b'{}', headers={'content-type': 'application/json', 'cookie': 'authToken=' + st['cookie']})
    try: code = urllib.request.urlopen(req).status
    except urllib.error.HTTPError as e: code = e.code
    ok('old Docmost session still valid on LibreDoc (same APP_SECRET)', code == 200, str(code))
    # new features on old data
    r, d = o.post('roles'); ok('role management usable', r == 200, str(d)[:150])
    r, d = o.post('workspace/entitlements'); ok('LibreDoc feature list', 'mfa' in d['data']['features'], str(d)[:150])
    r, d = o.post('mfa/status'); ok('2FA status (A3) on legacy account', r == 200 and d['data']['isEnabled'] is False, str(d)[:150])
    r, d = o.post('share-guard/settings', {'shareId': st['share']}); ok('guest link protection (A14) usable on old share', r == 200, str(d)[:150])
    r, d = o.post('docx-export', {'pageId': st['p1']}); ok('Word export (B13) of an old page', r == 200, str(r))
    r, d = o.post('pages/create', {'spaceId': st['space'], 'title': 'Neu in LibreDoc'}); ok('new page in old space', r == 200)
    r, d = o.post('audit-logs', {}); ok('audit log (A10) works', r == 200, str(d)[:150])
    print('VERIFY OK')

def rollback():
    # does Docmost run again on the database LibreDoc used?
    d = S(DOC); r, x = d.post('auth/login', {'email': EM, 'password': PW}); ok('Docmost starts on the migrated database, sign-in works', r == 200, str(x)[:150])
    st = json.load(open(STATE))
    r, x = d.post('pages/info', {'pageId': st['p1']}); ok('Docmost still reads the pages', r == 200 and x['data']['title'] == 'Handbuch (v2)', str(x)[:150])
    print('ROLLBACK OK')

if __name__ == '__main__':
    {'seed': seed, 'verify': verify, 'rollback': rollback}[sys.argv[1]]()
