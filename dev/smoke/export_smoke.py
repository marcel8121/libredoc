#!/usr/bin/env python3
"""Rauchtest fuer den Word-Export (B13): Inhalt, Bilder, Rechte, Export-Sperre (A8), Audit."""
import io, json, urllib.parse, subprocess, sys, time, urllib.request, urllib.error, http.cookiejar, uuid, zipfile

B = 'http://localhost:3000/api/'
DC = 'docker compose -f dev/docker-compose.libredoc.yml exec -T '
import struct, zlib
def png(r, g, b):
    def ch(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', 2, 2, 8, 2, 0, 0, 0)) + ch(b'IDAT', zlib.compress((b'\x00' + bytes((r, g, b)) * 2) * 2)) + ch(b'IEND', b'')
PNG_OWN, PNG_FOREIGN = png(200, 30, 30), png(30, 30, 200)

class S:
    def __init__(s, key=None):
        s.cj = http.cookiejar.CookieJar(); s.o = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.cj)); s.key = key
    def req(s, r):
        if s.key: r.add_header('authorization', 'Bearer ' + s.key)
        try:
            x = s.o.open(r); raw = x.read(); ct = x.headers.get('content-type', '')
            return x.status, (json.loads(raw or b'null') if 'json' in ct else raw), dict(x.headers)
        except urllib.error.HTTPError as e:
            raw = e.read()
            try: return e.code, json.loads(raw or b'null'), {}
            except Exception: return e.code, raw, {}
    def post(s, p, b=None):
        st, d, _ = s.req(urllib.request.Request(B + p, data=json.dumps(b or {}).encode(), headers={'content-type': 'application/json'})); return st, d
    def postraw(s, p, b):
        return s.req(urllib.request.Request(B + p, data=json.dumps(b).encode(), headers={'content-type': 'application/json'}))
    def upload(s, page_id, name, data):
        bd = uuid.uuid4().hex
        body = (f'--{bd}\r\nContent-Disposition: form-data; name="pageId"\r\n\r\n{page_id}\r\n'
                f'--{bd}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: image/png\r\n\r\n').encode() + data + f'\r\n--{bd}--\r\n'.encode()
        st, d, _ = s.req(urllib.request.Request(B + 'files/upload', data=body, headers={'content-type': 'multipart/form-data; boundary=' + bd})); return st, d

def ok(n, c, x=''):
    print(('OK   ' if c else 'FAIL ') + n, '' if c else x)
    if not c: sys.exit(1)

sh = lambda c: subprocess.run(c, shell=True, capture_output=True, text=True).stdout.strip()
q = lambda s: sh(DC + 'db psql -U libredoc -d libredoc -Atc "' + s + '"')
sh(DC + 'redis redis-cli flushall'); time.sleep(1)
o = S(); st, d = o.post('auth/login', {'email': 'admin@example.org', 'password': 'Testpasswort-123!'}); ok('Anmeldung', st == 200)

def cleanup():
    q("delete from spaces where slug in ('extest','exgeheim')"); q("delete from users where email='reader@ex.test'")
    o.post('workspace/update', {'disableExport': False})
cleanup()

st, d = o.post('workspace/entitlements'); ok('Feature export:docx gemeldet', 'export:docx' in d['data']['features'], str(d)[:200])
st, d = o.post('spaces/create', {'name': 'Ex Test', 'slug': 'extest'}); sid = d['data']['id']
st, d = o.post('spaces/create', {'name': 'Ex Geheim', 'slug': 'exgeheim'}); sid2 = d['data']['id']
st, d = o.post('pages/create', {'spaceId': sid, 'title': 'Bericht Ä'}); pid = d['data']['id']
st, d = o.post('pages/create', {'spaceId': sid2, 'title': 'Fremd'}); fid = d['data']['id']
st, d = o.upload(pid, 'eigen.png', PNG_OWN); own = d['data']['id'] if 'data' in d else d['id']
st, d = o.upload(fid, 'fremd.png', PNG_FOREIGN); foreign = d['data']['id'] if 'data' in d else d['id']
img = lambda a, n: {'type': 'image', 'attrs': {'attachmentId': a, 'src': f'/api/files/{a}/{n}', 'alt': n}}
content = {'type': 'doc', 'content': [
    {'type': 'heading', 'attrs': {'level': 2}, 'content': [{'type': 'text', 'text': 'Abschnitt'}]},
    {'type': 'paragraph', 'content': [{'type': 'text', 'text': 'Absatztext mit '}, {'type': 'text', 'marks': [{'type': 'bold'}], 'text': 'fett'}]},
    {'type': 'bulletList', 'content': [{'type': 'listItem', 'content': [{'type': 'paragraph', 'content': [{'type': 'text', 'text': 'Punkt eins'}]}]}]},
    {'type': 'table', 'content': [{'type': 'tableRow', 'content': [{'type': 'tableCell', 'content': [{'type': 'paragraph', 'content': [{'type': 'text', 'text': 'Zelle'}]}]}]}]},
    img(own, 'eigen.png'), img(foreign, 'fremd.png')]}
st, d = o.post('pages/update', {'pageId': pid, 'content': content, 'operation': 'replace', 'format': 'json'}); ok('Inhalt gesetzt', st == 200, str((st, d))[:200])
time.sleep(1.5)

st, raw, h = o.postraw('docx-export', {'pageId': pid}); ok('DOCX-Export 200', st == 200, str((st, raw))[:200])
ok('Dateiname und Typ', 'wordprocessingml' in h.get('Content-Type', h.get('content-type', '')) and 'Bericht' in urllib.parse.unquote(h.get('Content-Disposition', h.get('content-disposition', ''))), str(h))
z = zipfile.ZipFile(io.BytesIO(raw)); xml = z.read('word/document.xml').decode()
for t in ['Bericht Ä', 'Abschnitt', 'Absatztext', 'fett', 'Punkt eins', 'Zelle']:
    ok(f'Text im Dokument: {t}', t in xml)
media = [n for n in z.namelist() if n.startswith('word/media/') and not n.endswith('/')]
ok('Eigenes Bild eingebettet', len(media) >= 1, str(media))
# Fremdes Bild: Admin darf die fremde Seite sehen -> eingebettet (2). Leser des Bereichs extest nicht.
ok('Bild einer anderen sichtbaren Seite eingebettet (Admin)', len(media) == 2, str(media))

# Leser ohne Zugriff auf "Ex Geheim"
o.post('workspace/invites/create', {'emails': ['reader@ex.test'], 'role': 'member', 'groupIds': []})
iid = q("select id from workspace_invitations where email='reader@ex.test'"); tok = q("select token from workspace_invitations where email='reader@ex.test'")
r = S(); r.post('workspace/invites/accept', {'invitationId': iid, 'name': 'reader', 'password': 'passwort-zwoelf-12', 'token': tok}); r.post('auth/login', {'email': 'reader@ex.test', 'password': 'passwort-zwoelf-12'})
uid = q("select id from users where email='reader@ex.test'")
st, d = o.post('spaces/members/add', {'spaceId': sid, 'role': 'reader', 'userIds': [uid], 'groupIds': []}); ok('Leser im Bereich', st == 200)
st, raw, _ = r.postraw('docx-export', {'pageId': pid}); ok('Leser darf exportieren', st == 200, str((st, raw))[:150])
m = [n for n in zipfile.ZipFile(io.BytesIO(raw)).namelist() if n.startswith('word/media/') and not n.endswith('/')]
ok('Bild aus nicht sichtbarem Bereich wird NICHT eingebettet (Haertung gegenueber LT4)', len(m) == 1, str(m))
st, raw, _ = r.postraw('docx-export', {'pageId': fid}); ok('Seite ohne Leserecht: 403/404', st in (403, 404), str(st))
st, raw, _ = S().postraw('docx-export', {'pageId': pid}); ok('Ohne Anmeldung 401', st == 401, str(st))
st, raw, _ = o.postraw('docx-export', {'pageId': '00000000-0000-4000-8000-000000000000'}); ok('Unbekannte Seite 404', st == 404, str(st))

# Export-Sperre (A8)
st, d = o.post('spaces/update', {'spaceId': sid, 'disableExport': True}); ok('Export im Bereich gesperrt', st == 200)
st, raw, _ = o.postraw('docx-export', {'pageId': pid}); ok('DOCX bei Bereichs-Sperre 403', st == 403, str(st))
st, d = o.post('spaces/update', {'spaceId': sid, 'disableExport': False})
st, d = o.post('workspace/update', {'disableExport': True})
st, raw, _ = o.postraw('docx-export', {'pageId': pid}); ok('DOCX bei globaler Sperre 403', st == 403, str(st))
o.post('workspace/update', {'disableExport': False})
st, d = o.post('spaces/update', {'spaceId': sid2, 'disableExport': True})
st, raw, _ = o.postraw('docx-export', {'pageId': pid}); ok('Export erlaubt, Bild aus gesperrtem Bereich nicht eingebettet', st == 200 and len([n for n in zipfile.ZipFile(io.BytesIO(raw)).namelist() if n.startswith('word/media/') and not n.endswith('/')]) == 1, str(st))

# API-Schluessel nur lesen: erlaubt (wie Kern-Export)
exp = time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(time.time() + 3600))
st, d = o.post('api-keys/create', {'name': 'export-test', 'access': 'read', 'expiresAt': exp}); key = d['data']['token']; kid = d['data']['apiKey']['id']
st, raw, _ = S(key).postraw('docx-export', {'pageId': pid}); ok('API-Schluessel (nur lesen) darf exportieren', st == 200, str(st))
o.post('api-keys/revoke', {'apiKeyId': kid})

ev = q(f"select metadata->>'format' from audit where event='page.exported' and resource_id='{pid}'").split('\n')
ok('Audit: page.exported mit Format docx', 'docx' in ev, str(ev))

cleanup()
print('ALLES OK')
