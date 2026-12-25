#!/usr/bin/env python3
"""Smoke test for A8 (switches for export, comments, public sharing, trash retention) and B18 (logo)."""
import json, subprocess, sys, time, urllib.request, urllib.error, http.cookiejar, uuid

B = 'http://localhost:3000/api/'
DC = 'docker compose -f dev/docker-compose.libredoc.yml exec -T '
PNG = bytes.fromhex('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000001e221bc330000000049454e44ae426082')

class S:
    def __init__(s):
        s.cj = http.cookiejar.CookieJar(); s.o = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.cj))
    def req(s, r):
        try:
            x = s.o.open(r); raw = x.read(); ct = x.headers.get('content-type', '')
            return x.status, (json.loads(raw or b'null') if 'json' in ct else raw)
        except urllib.error.HTTPError as e:
            raw = e.read()
            try: return e.code, json.loads(raw or b'null')
            except Exception: return e.code, raw
    def post(s, p, b=None):
        return s.req(urllib.request.Request(B + p, data=json.dumps(b or {}).encode(), headers={'content-type': 'application/json'}))
    def upload(s, path, fields, name, data):
        bd = uuid.uuid4().hex
        body = b''.join(f'--{bd}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode() for k, v in fields.items())
        body += (f'--{bd}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: image/png\r\n\r\n').encode() + data + f'\r\n--{bd}--\r\n'.encode()
        return s.req(urllib.request.Request(B + path, data=body, headers={'content-type': 'multipart/form-data; boundary=' + bd}))

def ok(n, c, x=''):
    print(('OK   ' if c else 'FAIL ') + n, '' if c else x)
    if not c: sys.exit(1)

sh = lambda c: subprocess.run(c, shell=True, capture_output=True, text=True).stdout.strip()
q = lambda s: sh(DC + 'db psql -U libredoc -d libredoc -Atc "' + s + '"')
sh(DC + 'redis redis-cli flushall'); time.sleep(1)
EM, PW = 'admin@example.org', 'Testpasswort-123!'
o = S(); st, d = o.post('auth/login', {'email': EM, 'password': PW}); ok('sign-in', st == 200, str((st, d)))
ws = lambda: o.post('workspace/info')[1]['data']
settings = lambda: ws().get('settings') or {}

def cleanup():
    q("delete from spaces where slug='settest'"); q("delete from users where email='viewer@set.test'")
    o.post('workspace/update', {'disableExport': False}); o.post('workspace/update', {'disablePublicSharing': False}); o.post('workspace/update', {'trashRetentionDays': 30})
cleanup()

st, d = o.post('workspace/entitlements'); feats = set(d['data']['features']) if st == 200 else set()
ok('features reported', {'export:controls', 'comment:viewer', 'sharing:controls', 'retention'} <= feats, str(feats))

st, d = o.post('spaces/create', {'name': 'Set Test', 'slug': 'settest'}); sid = d['data']['id']
st, d = o.post('pages/create', {'spaceId': sid, 'title': 'Exportseite'}); pid = d['data']['id']
exp = lambda c=o: c.post('pages/export', {'pageId': pid, 'format': 'markdown', 'includeChildren': False, 'includeAttachments': False})
sexp = lambda c=o: c.post('spaces/export', {'spaceId': sid, 'format': 'markdown', 'includeAttachments': False})

# --- export
st, d = exp(); ok('export initially allowed', st == 200, str((st, d))[:150])
st, d = o.post('workspace/update', {'disableExport': True}); ok('export globally locked', st == 200, str((st, d)))
ok('setting visible in workspace', settings().get('export', {}).get('disabled') is True)
st, d = exp(); ok('page export forbidden server-side (403)', st == 403, str((st, d))[:150])
st, d = sexp(); ok('space export forbidden server-side (403)', st == 403, str((st, d))[:150])
st, d = o.post('workspace/update', {'disableExport': False}); ok('export globally allowed again', st == 200)
st, d = exp(); ok('export possible again', st == 200)
st, d = o.post('spaces/update', {'spaceId': sid, 'disableExport': True}); ok('export locked in space', st == 200, str((st, d)))
st, d = exp(); ok('page export in locked space forbidden (403)', st == 403, str((st, d))[:150])
st, d = o.post('spaces/update', {'spaceId': sid, 'disableExport': False}); ok('space lock lifted', st == 200)

# --- comments for readers
q("delete from users where email='viewer@set.test'")
o.post('workspace/invites/create', {'emails': ['viewer@set.test'], 'role': 'member', 'groupIds': []})
iid = q("select id from workspace_invitations where email='viewer@set.test'"); tok = q("select token from workspace_invitations where email='viewer@set.test'")
v = S(); st, d = v.post('workspace/invites/accept', {'invitationId': iid, 'name': 'viewer', 'password': 'passwort-zwoelf-12', 'token': tok}); v.post('auth/login', {'email': 'viewer@set.test', 'password': 'passwort-zwoelf-12'})
uid = q("select id from users where email='viewer@set.test'")
st, d = o.post('spaces/members/add', {'spaceId': sid, 'role': 'reader', 'userIds': [uid], 'groupIds': []}); ok('reader in space', st == 200, str((st, d)))
comment = lambda: v.post('comments/create', {'pageId': pid, 'content': json.dumps({'type': 'doc', 'content': [{'type': 'paragraph', 'content': [{'type': 'text', 'text': 'Hallo'}]}]}), 'type': 'page'})
st, d = comment(); ok('reader may not comment at first (403)', st == 403, str((st, d))[:150])
st, d = o.post('spaces/update', {'spaceId': sid, 'allowViewerComments': True}); ok('comments for readers allowed', st == 200, str((st, d)))
st, d = comment(); ok('reader may now comment', st == 200, str((st, d))[:150])
st, d = o.post('spaces/update', {'spaceId': sid, 'allowViewerComments': False}); ok('locked again', st == 200)
st, d = comment(); ok('reader may not comment again (403)', st == 403, str((st, d))[:150])
st, d = v.post('workspace/update', {'disableExport': True}); ok('member may not change the workspace (403)', st == 403, str((st, d))[:100])
st, d = v.post('spaces/update', {'spaceId': sid, 'disableExport': True}); ok('reader may not change the space (403)', st == 403, str((st, d))[:100])

# --- public sharing
st, d = o.post('shares/create', {'pageId': pid, 'includeSubPages': True, 'searchIndexing': False}); ok('share created', st == 200); key = d['data']['key']
st, d = o.post('spaces/update', {'spaceId': sid, 'disablePublicSharing': True}); ok('sharing locked in space', st == 200, str((st, d)))
ok('existing share of the space deleted', q(f"select count(*) from shares where key='{key}'") == '0')
st, d = o.post('shares/create', {'pageId': pid, 'includeSubPages': True, 'searchIndexing': False}); ok('new share in locked space forbidden (403)', st == 403, str((st, d))[:100])
st, d = o.post('spaces/update', {'spaceId': sid, 'disablePublicSharing': False}); ok('space sharing lock lifted', st == 200)
st, d = o.post('shares/create', {'pageId': pid, 'includeSubPages': True, 'searchIndexing': False}); ok('share possible again', st == 200)
st, d = o.post('workspace/update', {'disablePublicSharing': True}); ok('sharing globally locked', st == 200, str((st, d)))
ok('all shares of the workspace deleted', q(f"select count(*) from shares where space_id='{sid}'") == '0')
st, d = o.post('shares/create', {'pageId': pid, 'includeSubPages': True, 'searchIndexing': False}); ok('share globally forbidden (403)', st == 403)
st, d = o.post('workspace/update', {'disablePublicSharing': False}); ok('globally allowed again', st == 200)

# --- trash retention
st, d = o.post('workspace/update', {'trashRetentionDays': 90}); ok('trash retention 90 days', st == 200 and ws().get('trashRetentionDays') == 90, str((st, d))[:150])
st, d = o.post('workspace/update', {'trashRetentionDays': 0}); ok('invalid retention rejected (400)', st == 400, str((st, d))[:150])
st, d = o.post('workspace/update', {'trashRetentionDays': 30}); ok('retention back to 30', st == 200)

# --- audit
ev = q("select event, changes::text from audit where event like 'workspace.%' or event like 'space.%' order by created_at desc limit 40")
ok('audit contains the changes', 'disableExport' in ev and 'disablePublicSharing' in ev, ev[:300])

# --- B18 logo
st, d = o.upload('attachments/upload-image', {'type': 'workspace-icon'}, 'logo.png', PNG); ok('logo uploaded', st == 200, str((st, d))[:200])
logo = ws().get('logo'); ok('logo set in workspace', bool(logo), str(logo))
pub = S(); st, d = pub.post('workspace/public'); ok('logo is in the public data (sign-in page)', st == 200 and d['data']['logo'] == logo, str(d)[:200])
st, raw = pub.req(urllib.request.Request(B + 'attachments/img/workspace-icon/' + logo)); ok('logo retrievable without sign-in', st == 200 and raw[:4] == b'\x89PNG', str(st))
st, d = v.upload('attachments/upload-image', {'type': 'workspace-icon'}, 'logo.png', PNG); ok('member may not change the logo (403)', st == 403, str((st, d))[:100])
st, d = o.post('attachments/remove-icon', {'type': 'workspace-icon'}); ok('logo removed', st == 200 and not ws().get('logo'), str((st, d))[:150])

cleanup()
print('ALL OK')
