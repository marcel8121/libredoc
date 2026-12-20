#!/usr/bin/env python3
"""Rauchtest fuer A8 (Schalter fuer Export, Kommentare, oeffentliches Teilen, Papierkorb-Frist) und B18 (Logo)."""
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
o = S(); st, d = o.post('auth/login', {'email': EM, 'password': PW}); ok('Anmeldung', st == 200, str((st, d)))
ws = lambda: o.post('workspace/info')[1]['data']
settings = lambda: ws().get('settings') or {}

def cleanup():
    q("delete from spaces where slug='settest'"); q("delete from users where email='viewer@set.test'")
    o.post('workspace/update', {'disableExport': False}); o.post('workspace/update', {'disablePublicSharing': False}); o.post('workspace/update', {'trashRetentionDays': 30})
cleanup()

st, d = o.post('workspace/entitlements'); feats = set(d['data']['features']) if st == 200 else set()
ok('Features gemeldet', {'export:controls', 'comment:viewer', 'sharing:controls', 'retention'} <= feats, str(feats))

st, d = o.post('spaces/create', {'name': 'Set Test', 'slug': 'settest'}); sid = d['data']['id']
st, d = o.post('pages/create', {'spaceId': sid, 'title': 'Exportseite'}); pid = d['data']['id']
exp = lambda c=o: c.post('pages/export', {'pageId': pid, 'format': 'markdown', 'includeChildren': False, 'includeAttachments': False})
sexp = lambda c=o: c.post('spaces/export', {'spaceId': sid, 'format': 'markdown', 'includeAttachments': False})

# --- Export
st, d = exp(); ok('Export zunaechst erlaubt', st == 200, str((st, d))[:150])
st, d = o.post('workspace/update', {'disableExport': True}); ok('Export global gesperrt', st == 200, str((st, d)))
ok('Einstellung im Arbeitsbereich sichtbar', settings().get('export', {}).get('disabled') is True)
st, d = exp(); ok('Seiten-Export serverseitig verboten (403)', st == 403, str((st, d))[:150])
st, d = sexp(); ok('Bereichs-Export serverseitig verboten (403)', st == 403, str((st, d))[:150])
st, d = o.post('workspace/update', {'disableExport': False}); ok('Export global wieder erlaubt', st == 200)
st, d = exp(); ok('Export wieder moeglich', st == 200)
st, d = o.post('spaces/update', {'spaceId': sid, 'disableExport': True}); ok('Export im Bereich gesperrt', st == 200, str((st, d)))
st, d = exp(); ok('Seiten-Export im gesperrten Bereich verboten (403)', st == 403, str((st, d))[:150])
st, d = o.post('spaces/update', {'spaceId': sid, 'disableExport': False}); ok('Bereichs-Sperre aufgehoben', st == 200)

# --- Kommentare fuer Leser
q("delete from users where email='viewer@set.test'")
o.post('workspace/invites/create', {'emails': ['viewer@set.test'], 'role': 'member', 'groupIds': []})
iid = q("select id from workspace_invitations where email='viewer@set.test'"); tok = q("select token from workspace_invitations where email='viewer@set.test'")
v = S(); st, d = v.post('workspace/invites/accept', {'invitationId': iid, 'name': 'viewer', 'password': 'passwort-zwoelf-12', 'token': tok}); v.post('auth/login', {'email': 'viewer@set.test', 'password': 'passwort-zwoelf-12'})
uid = q("select id from users where email='viewer@set.test'")
st, d = o.post('spaces/members/add', {'spaceId': sid, 'role': 'reader', 'userIds': [uid], 'groupIds': []}); ok('Leser im Bereich', st == 200, str((st, d)))
comment = lambda: v.post('comments/create', {'pageId': pid, 'content': json.dumps({'type': 'doc', 'content': [{'type': 'paragraph', 'content': [{'type': 'text', 'text': 'Hallo'}]}]}), 'type': 'page'})
st, d = comment(); ok('Leser darf zunaechst nicht kommentieren (403)', st == 403, str((st, d))[:150])
st, d = o.post('spaces/update', {'spaceId': sid, 'allowViewerComments': True}); ok('Kommentare fuer Leser erlaubt', st == 200, str((st, d)))
st, d = comment(); ok('Leser darf jetzt kommentieren', st == 200, str((st, d))[:150])
st, d = o.post('spaces/update', {'spaceId': sid, 'allowViewerComments': False}); ok('Wieder gesperrt', st == 200)
st, d = comment(); ok('Leser darf wieder nicht kommentieren (403)', st == 403, str((st, d))[:150])
st, d = v.post('workspace/update', {'disableExport': True}); ok('Mitglied darf Arbeitsbereich nicht aendern (403)', st == 403, str((st, d))[:100])
st, d = v.post('spaces/update', {'spaceId': sid, 'disableExport': True}); ok('Leser darf Bereich nicht aendern (403)', st == 403, str((st, d))[:100])

# --- Oeffentliches Teilen
st, d = o.post('shares/create', {'pageId': pid, 'includeSubPages': True, 'searchIndexing': False}); ok('Freigabe angelegt', st == 200); key = d['data']['key']
st, d = o.post('spaces/update', {'spaceId': sid, 'disablePublicSharing': True}); ok('Teilen im Bereich gesperrt', st == 200, str((st, d)))
ok('Vorhandene Freigabe des Bereichs geloescht', q(f"select count(*) from shares where key='{key}'") == '0')
st, d = o.post('shares/create', {'pageId': pid, 'includeSubPages': True, 'searchIndexing': False}); ok('Neue Freigabe im gesperrten Bereich verboten (403)', st == 403, str((st, d))[:100])
st, d = o.post('spaces/update', {'spaceId': sid, 'disablePublicSharing': False}); ok('Bereichs-Teilsperre aufgehoben', st == 200)
st, d = o.post('shares/create', {'pageId': pid, 'includeSubPages': True, 'searchIndexing': False}); ok('Freigabe wieder moeglich', st == 200)
st, d = o.post('workspace/update', {'disablePublicSharing': True}); ok('Teilen global gesperrt', st == 200, str((st, d)))
ok('Alle Freigaben des Arbeitsbereichs geloescht', q(f"select count(*) from shares where space_id='{sid}'") == '0')
st, d = o.post('shares/create', {'pageId': pid, 'includeSubPages': True, 'searchIndexing': False}); ok('Freigabe global verboten (403)', st == 403)
st, d = o.post('workspace/update', {'disablePublicSharing': False}); ok('Global wieder erlaubt', st == 200)

# --- Papierkorb-Frist
st, d = o.post('workspace/update', {'trashRetentionDays': 90}); ok('Papierkorb-Frist 90 Tage', st == 200 and ws().get('trashRetentionDays') == 90, str((st, d))[:150])
st, d = o.post('workspace/update', {'trashRetentionDays': 0}); ok('Ungueltige Frist abgelehnt (400)', st == 400, str((st, d))[:150])
st, d = o.post('workspace/update', {'trashRetentionDays': 30}); ok('Frist zurueck auf 30', st == 200)

# --- Audit
ev = q("select event, changes::text from audit where event like 'workspace.%' or event like 'space.%' order by created_at desc limit 40")
ok('Audit enthaelt die Aenderungen', 'disableExport' in ev and 'disablePublicSharing' in ev, ev[:300])

# --- B18 Logo
st, d = o.upload('attachments/upload-image', {'type': 'workspace-icon'}, 'logo.png', PNG); ok('Logo hochgeladen', st == 200, str((st, d))[:200])
logo = ws().get('logo'); ok('Logo im Arbeitsbereich gesetzt', bool(logo), str(logo))
pub = S(); st, d = pub.post('workspace/public'); ok('Logo ist in den oeffentlichen Daten (Anmeldeseite)', st == 200 and d['data']['logo'] == logo, str(d)[:200])
st, raw = pub.req(urllib.request.Request(B + 'attachments/img/workspace-icon/' + logo)); ok('Logo ohne Anmeldung abrufbar', st == 200 and raw[:4] == b'\x89PNG', str(st))
st, d = v.upload('attachments/upload-image', {'type': 'workspace-icon'}, 'logo.png', PNG); ok('Mitglied darf Logo nicht aendern (403)', st == 403, str((st, d))[:100])
st, d = o.post('attachments/remove-icon', {'type': 'workspace-icon'}); ok('Logo entfernt', st == 200 and not ws().get('logo'), str((st, d))[:150])

cleanup()
print('ALLES OK')
