#!/usr/bin/env python3
"""Rauchtest fuer Gastlinks (A14): Ablaufdatum und Passwort bei oeffentlichen Links, gegen einen laufenden Stack."""
import json, re, subprocess, sys, time, urllib.request, urllib.error, http.cookiejar, uuid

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
    def get(s, p, base=B):
        return s.req(urllib.request.Request(base + p))
    def upload(s, page_id, name, data):
        bd = uuid.uuid4().hex
        body = (f'--{bd}\r\nContent-Disposition: form-data; name="pageId"\r\n\r\n{page_id}\r\n'
                f'--{bd}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: image/png\r\n\r\n').encode() + data + f'\r\n--{bd}--\r\n'.encode()
        return s.req(urllib.request.Request(B + 'files/upload', data=body, headers={'content-type': 'multipart/form-data; boundary=' + bd}))
    def cookie_names(s): return [c.name for c in s.cj]

def ok(n, c, x=''):
    print(('OK   ' if c else 'FAIL ') + n, '' if c else x)
    if not c: sys.exit(1)

sh = lambda c: subprocess.run(c, shell=True, capture_output=True, text=True).stdout.strip()
q = lambda s: sh(DC + 'db psql -U libredoc -d libredoc -Atc "' + s + '"')
sh(DC + 'redis redis-cli flushall'); time.sleep(1)
EM, PW = 'admin@example.org', 'Testpasswort-123!'
o = S(); st, d = o.post('auth/login', {'email': EM, 'password': PW}); ok('Anmeldung', st == 200, str((st, d)))

q("delete from spaces where slug='sgtest'")
st, d = o.post('spaces/create', {'name': 'SG Test', 'slug': 'sgtest'}); ok('Bereich angelegt', st == 200, str((st, d))); sid = d['data']['id']
st, d = o.post('pages/create', {'spaceId': sid, 'title': 'Geheim Eltern'}); pid = d['data']['id']; pslug = d['data']['slugId']
st, d = o.post('pages/create', {'spaceId': sid, 'title': 'Unterseite', 'parentPageId': pid}); cid = d['data']['id']; cslug = d['data']['slugId']
st, d = o.upload(pid, 'bild.png', PNG); ok('Bild hochgeladen', st == 200, str((st, d))[:200])
att = d['data']['id'] if 'data' in d else d['id']
img = {'type': 'image', 'attrs': {'attachmentId': att, 'src': f'/api/files/{att}/bild.png', 'alt': 'x'}}
st, d = o.post('pages/update', {'pageId': pid, 'content': {'type': 'doc', 'content': [{'type': 'paragraph', 'content': [{'type': 'text', 'text': 'Geheimtext Eltern'}]}, img]}, 'operation': 'replace', 'format': 'json'})
ok('Inhalt mit Bild gesetzt', st == 200, str((st, d))[:200])
time.sleep(2)

st, d = o.post('shares/create', {'pageId': pid, 'includeSubPages': True, 'searchIndexing': False}); ok('Freigabe angelegt', st == 200, str((st, d))); sh_id = d['data']['id']; sh_key = d['data']['key']
st, d = o.post('shares/create', {'pageId': cid, 'includeSubPages': False, 'searchIndexing': False}); ok('Eigene Freigabe der Unterseite', st == 200); ch_id = d['data']['id']; ch_key = d['data']['key']

pub = S()
def page_info(client, slug): return client.post('shares/page-info', {'pageId': slug})
def public_img(client):
    st, d = page_info(client, pslug)
    if st != 200: return None
    m = re.search(r'"(/api/files/public/[^"]+)"', json.dumps(d))
    return m.group(1).replace('\\u0026', '&') if m else None

# --- ohne Schutz
st, d = page_info(pub, pslug); ok('Ohne Schutz lesbar', st == 200 and 'Geheimtext' in json.dumps(d), str((st, d))[:200])
url = public_img(pub); ok('Oeffentliche Bild-URL im Inhalt', url is not None)
st, raw = pub.get(url[len('/api/'):]); ok('Bild ohne Schutz abrufbar', st == 200 and raw[:4] == b'\x89PNG', str(st))

# --- Einstellungen: Pruefungen
st, d = o.post('share-guard/settings', {'shareId': sh_id}); ok('Einstellungen lesbar', st == 200 and d['data']['hasPassword'] is False and d['data']['expiresAt'] is None, str(d))
st, d = o.post('share-guard/update', {'shareId': sh_id, 'expiresAt': '2020-01-01T00:00:00Z'}); ok('Ablaufdatum in der Vergangenheit abgelehnt (400)', st == 400, str((st, d)))
st, d = o.post('share-guard/update', {'shareId': sh_id, 'expiresAt': 'morgen'}); ok('Ungueltiges Datum abgelehnt (400)', st == 400, str((st, d)))
st, d = o.post('share-guard/update', {'shareId': sh_id, 'password': 'kurz'}); ok('Zu kurzes Passwort abgelehnt (400)', st == 400, str((st, d)))
st, d = o.post('share-guard/update', {'shareId': sh_id, 'password': 'ä' * 40}); ok('Zu langes Passwort (>72 Byte) abgelehnt (400)', st == 400, str((st, d)))
st, d = pub.post('share-guard/settings', {'shareId': sh_id}); ok('Einstellungen nur angemeldet', st in (401, 403), str(st))
st, d = pub.post('share-guard/update', {'shareId': sh_id, 'password': 'geheimes-passwort'}); ok('Aendern nur angemeldet', st in (401, 403), str(st))

# --- Stufe 1: Ablauf
future = time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(time.time() + 86400))
st, d = o.post('share-guard/update', {'shareId': sh_id, 'expiresAt': future}); ok('Ablaufdatum gesetzt', st == 200 and d['data']['expiresAt'], str((st, d)))
st, d = page_info(pub, pslug); ok('Vor Ablauf lesbar', st == 200)
q(f"update libredoc_share_settings set expires_at = now() - interval '1 minute' where share_id='{sh_id}'")
time.sleep(0.5)
exp_pub = S()
for name, call in [('page-info', lambda c: page_info(c, pslug)), ('page-info (Unterseite)', lambda c: page_info(c, cslug)),
                   ('tree', lambda c: c.post('shares/tree', {'shareId': sh_key})), ('info', lambda c: c.post('shares/info', {'shareId': sh_key})),
                   ('share-search', lambda c: c.post('search/share-search', {'shareId': sh_key, 'query': 'Geheim'})),
                   ('transclusion', lambda c: c.post('shares/transclusion/lookup', {'shareId': sh_key, 'references': []}))]:
    st, d = call(exp_pub); ok(f'Abgelaufen: {name} -> 410', st == 410 and isinstance(d, dict) and d.get('code') == 'SHARE_EXPIRED', str((st, d))[:200])
st, raw = exp_pub.get(url[len('/api/'):]); ok('Abgelaufen: bereits ausgegebene Bild-URL funktioniert nicht mehr (410)', st == 410, str(st))
st, d = o.post('shares/for-page', {'pageId': pid}); ok('Angemeldet sieht die Freigabe weiterhin', st == 200)
# Vorschau (og:title) gibt keinen Titel preis
st, html = exp_pub.get(f'share/{sh_key}/p/geheim-eltern-{pslug}', base='http://localhost:3000/')
ok('Vorschau ohne Titel und mit noindex', st == 200 and b'Geheim Eltern' not in html and b'noindex' in html, str(html[:300]))
st, d = o.post('share-guard/update', {'shareId': sh_id, 'expiresAt': None}); ok('Ablauf entfernt', st == 200 and d['data']['expiresAt'] is None)
st, d = page_info(S(), pslug); ok('Nach Entfernen wieder lesbar', st == 200)

# --- Stufe 2: Passwort
PWD = 'geheimes-passwort'
st, d = o.post('share-guard/update', {'shareId': sh_id, 'password': PWD}); ok('Passwort gesetzt', st == 200 and d['data']['hasPassword'] is True and PWD not in json.dumps(d), str(d))
h = q(f"select password_hash from libredoc_share_settings where share_id='{sh_id}'"); ok('Passwort als bcrypt-Hash gespeichert', h.startswith('$2') and PWD not in h)
guest = S()
for name, call in [('page-info', lambda c: page_info(c, pslug)), ('tree', lambda c: c.post('shares/tree', {'shareId': sh_key})),
                   ('info', lambda c: c.post('shares/info', {'shareId': sh_key})), ('share-search', lambda c: c.post('search/share-search', {'shareId': sh_key, 'query': 'Geheim'}))]:
    st, d = call(guest); ok(f'Mit Passwort: {name} ohne Freischaltung -> 403', st == 403 and d.get('code') == 'SHARE_PASSWORD_REQUIRED' and d.get('shareId') == sh_id and 'Geheimtext' not in json.dumps(d), str((st, d))[:200])
st, d = page_info(guest, cslug); ok('Unterseite mit eigener, ungeschuetzter Freigabe ist trotzdem geschuetzt (strengste gilt)', st == 403 and d.get('shareId') == sh_id, str((st, d))[:200])
st, raw = guest.get(url[len('/api/'):]); ok('Bild ohne Freischaltung -> 403', st == 403, str(st))
st, html = guest.get(f'share/{sh_key}/p/geheim-eltern-{pslug}', base='http://localhost:3000/')
ok('Vorschau ohne Titel', st == 200 and b'Geheim Eltern' not in html and b'noindex' in html)

st, d = guest.post('share-guard/unlock', {'shareId': sh_id, 'password': 'falsch-falsch'}); ok('Falsches Passwort -> 403 (SHARE_PASSWORD_INVALID)', st == 403 and d.get('code') == 'SHARE_PASSWORD_INVALID', str((st, d)))
ok('Kein Cookie bei falschem Passwort', not guest.cookie_names() or all(not n.startswith('libredoc_share_') for n in guest.cookie_names()))
st, d = page_info(guest, pslug); ok('Weiterhin gesperrt', st == 403)
st, d = guest.post('share-guard/unlock', {'shareId': sh_key, 'password': PWD}); ok('Richtiges Passwort (Schluessel statt ID) -> 200', st == 200 and d['data']['ok'] is True, str((st, d)))
cookie = [c for c in guest.cj if c.name == f'libredoc_share_{sh_id}']; ok('Cookie gesetzt: httpOnly, Pfad /', len(cookie) == 1 and cookie[0].has_nonstandard_attr('HttpOnly') and cookie[0].path == '/', str(cookie))
st, d = page_info(guest, pslug); ok('Nach Freischaltung lesbar', st == 200 and 'Geheimtext' in json.dumps(d), str((st, d))[:200])
st, d = page_info(guest, cslug); ok('Unterseite nach Freischaltung lesbar', st == 200, str((st, d))[:200])
st, d = guest.post('shares/tree', {'shareId': sh_key}); ok('Baum nach Freischaltung lesbar', st == 200)
url = public_img(guest); st, raw = guest.get(url[len('/api/'):]); ok('Bild nach Freischaltung abrufbar', st == 200 and raw[:4] == b'\x89PNG', str(st))
st, raw = S().get(url[len('/api/'):]); ok('Dieselbe Bild-URL ohne Cookie bleibt gesperrt (403)', st == 403, str(st))

# Cookie gilt nach Passwortwechsel nicht mehr
st, d = o.post('share-guard/update', {'shareId': sh_id, 'password': 'ganz-neues-passwort'}); ok('Passwort geaendert', st == 200)
st, d = page_info(guest, pslug); ok('Alte Freischaltung nach Passwortwechsel ungueltig', st == 403, str((st, d))[:100])
# gefaelschtes Cookie
fake = S(); import http.cookiejar as hc
fake.cj.set_cookie(hc.Cookie(0, f'libredoc_share_{sh_id}', f'{int(time.time()*1000)+3600000}.abcdef', None, False, 'localhost', False, False, '/', True, False, None, False, None, None, {}))
st, d = page_info(fake, pslug); ok('Gefaelschtes Cookie wird abgelehnt', st == 403)

# Fehlversuche pro Freigabe begrenzt
st, d = o.post('share-guard/update', {'shareId': sh_id, 'password': PWD}); ok('Passwort zurueckgesetzt', st == 200)
sh(DC + 'redis redis-cli flushall'); time.sleep(1)
lockclient = S(); codes = []; msgs = []
clear_ip = lambda: sh(DC + "redis sh -c \"redis-cli --scan --pattern 'throttle:*' | xargs -r redis-cli del\" >/dev/null")
for i in range(35):
    if i % 8 == 0: clear_ip()  # pro IP greift zuerst die Drosselung (10/min); hier geht es um die Sperre pro Freigabe
    st, d = lockclient.post('share-guard/unlock', {'shareId': sh_id, 'password': f'falsch-{i}-falsch'}); codes.append(st); msgs.append(str(d))
ok('Nach vielen Fehlversuchen: Sperre pro Freigabe (429, nicht die IP-Drosselung)', any(c == 429 and 'wrong passwords' in m for c, m in zip(codes, msgs)), str(list(zip(codes, msgs))[-4:]))
clear_ip()
st, d = lockclient.post('share-guard/unlock', {'shareId': sh_id, 'password': PWD}); ok('Auch das richtige Passwort ist waehrend der Sperre abgewiesen (429)', st == 429 and 'wrong passwords' in str(d), str((st, d)))
sh(DC + 'redis redis-cli flushall'); time.sleep(1)

# --- Audit
ev = q("select event from audit where resource_type='share' order by created_at").split('\n')
ok('Audit: share.updated, share.unlock_failed', 'share.updated' in ev and 'share.unlock_failed' in ev, str(ev))
au = q("select coalesce(changes::text,'') || coalesce(metadata::text,'') from audit where event='share.updated'")
ok('Audit enthaelt kein Passwort', PWD not in au and 'ganz-neues' not in au and '$2' not in au)

# --- Passwort entfernen / Freigabe loeschen raeumt auf
st, d = o.post('share-guard/update', {'shareId': sh_id, 'password': None}); ok('Passwort entfernt', st == 200 and d['data']['hasPassword'] is False)
ok('Zeile ohne Ablauf und Passwort entfernt', q(f"select count(*) from libredoc_share_settings where share_id='{sh_id}'") == '0')
st, d = o.post('share-guard/update', {'shareId': sh_id, 'password': PWD}); st, d = o.post('shares/delete', {'shareId': sh_id})
ok('Freigabe loeschen entfernt die Einstellungen', q(f"select count(*) from libredoc_share_settings where share_id='{sh_id}'") == '0')

# --- Nicht-Bearbeiter
q("delete from users where email='sg1@sg.test'")
o.post('workspace/invites/create', {'emails': ['sg1@sg.test'], 'role': 'member', 'groupIds': []})
iid = q("select id from workspace_invitations where email='sg1@sg.test'"); tok = q("select token from workspace_invitations where email='sg1@sg.test'")
u = S(); st, d = u.post('workspace/invites/accept', {'invitationId': iid, 'name': 'sg1', 'password': 'passwort-zwoelf-12', 'token': tok}); u.post('auth/login', {'email': 'sg1@sg.test', 'password': 'passwort-zwoelf-12'})
st, d = u.post('share-guard/update', {'shareId': ch_id, 'password': PWD}); ok('Person ohne Bearbeitungsrecht darf nicht aendern (403)', st in (403, 404), str((st, d)))

# --- Aufraeumen
q("delete from spaces where slug='sgtest'"); q("delete from users where email='sg1@sg.test'")
print('ALLES OK')
