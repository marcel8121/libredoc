#!/usr/bin/env python3
"""Smoke test for guest links (A14): expiry date and password on public links, against a running stack."""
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
o = S(); st, d = o.post('auth/login', {'email': EM, 'password': PW}); ok('sign-in', st == 200, str((st, d)))

q("delete from spaces where slug='sgtest'")
st, d = o.post('spaces/create', {'name': 'SG Test', 'slug': 'sgtest'}); ok('space created', st == 200, str((st, d))); sid = d['data']['id']
st, d = o.post('pages/create', {'spaceId': sid, 'title': 'Geheim Eltern'}); pid = d['data']['id']; pslug = d['data']['slugId']
st, d = o.post('pages/create', {'spaceId': sid, 'title': 'Unterseite', 'parentPageId': pid}); cid = d['data']['id']; cslug = d['data']['slugId']
st, d = o.upload(pid, 'bild.png', PNG); ok('image uploaded', st == 200, str((st, d))[:200])
att = d['data']['id'] if 'data' in d else d['id']
img = {'type': 'image', 'attrs': {'attachmentId': att, 'src': f'/api/files/{att}/bild.png', 'alt': 'x'}}
st, d = o.post('pages/update', {'pageId': pid, 'content': {'type': 'doc', 'content': [{'type': 'paragraph', 'content': [{'type': 'text', 'text': 'Geheimtext Eltern'}]}, img]}, 'operation': 'replace', 'format': 'json'})
ok('content with image set', st == 200, str((st, d))[:200])
time.sleep(2)

st, d = o.post('shares/create', {'pageId': pid, 'includeSubPages': True, 'searchIndexing': False}); ok('share created', st == 200, str((st, d))); sh_id = d['data']['id']; sh_key = d['data']['key']
st, d = o.post('shares/create', {'pageId': cid, 'includeSubPages': False, 'searchIndexing': False}); ok('own share of the subterseite', st == 200); ch_id = d['data']['id']; ch_key = d['data']['key']

pub = S()
def page_info(client, slug): return client.post('shares/page-info', {'pageId': slug})
def public_img(client):
    st, d = page_info(client, pslug)
    if st != 200: return None
    m = re.search(r'"(/api/files/public/[^"]+)"', json.dumps(d))
    return m.group(1).replace('\\u0026', '&') if m else None

# --- without protection
st, d = page_info(pub, pslug); ok('readable without protection', st == 200 and 'Geheimtext' in json.dumps(d), str((st, d))[:200])
url = public_img(pub); ok('public image URL in content', url is not None)
st, raw = pub.get(url[len('/api/'):]); ok('image retrievable without protection', st == 200 and raw[:4] == b'\x89PNG', str(st))

# --- settings: checks
st, d = o.post('share-guard/settings', {'shareId': sh_id}); ok('settings readable', st == 200 and d['data']['hasPassword'] is False and d['data']['expiresAt'] is None, str(d))
st, d = o.post('share-guard/update', {'shareId': sh_id, 'expiresAt': '2020-01-01T00:00:00Z'}); ok('expiry date in the pastheit abgelehnt (400)', st == 400, str((st, d)))
st, d = o.post('share-guard/update', {'shareId': sh_id, 'expiresAt': 'morgen'}); ok('invalid date rejected (400)', st == 400, str((st, d)))
st, d = o.post('share-guard/update', {'shareId': sh_id, 'password': 'kurz'}); ok('password too short rejected (400)', st == 400, str((st, d)))
st, d = o.post('share-guard/update', {'shareId': sh_id, 'password': 'ä' * 40}); ok('password too long (>72 bytes) rejected (400)', st == 400, str((st, d)))
st, d = pub.post('share-guard/settings', {'shareId': sh_id}); ok('settings only when signed in', st in (401, 403), str(st))
st, d = pub.post('share-guard/update', {'shareId': sh_id, 'password': 'geheimes-passwort'}); ok('changing only when signed in', st in (401, 403), str(st))

# --- level 1: expiry
future = time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(time.time() + 86400))
st, d = o.post('share-guard/update', {'shareId': sh_id, 'expiresAt': future}); ok('expiry date set', st == 200 and d['data']['expiresAt'], str((st, d)))
st, d = page_info(pub, pslug); ok('readable before expiry', st == 200)
q(f"update libredoc_share_settings set expires_at = now() - interval '1 minute' where share_id='{sh_id}'")
time.sleep(0.5)
exp_pub = S()
for name, call in [('page-info', lambda c: page_info(c, pslug)), ('page-info (Unterseite)', lambda c: page_info(c, cslug)),
                   ('tree', lambda c: c.post('shares/tree', {'shareId': sh_key})), ('info', lambda c: c.post('shares/info', {'shareId': sh_key})),
                   ('share-search', lambda c: c.post('search/share-search', {'shareId': sh_key, 'query': 'Geheim'})),
                   ('transclusion', lambda c: c.post('shares/transclusion/lookup', {'shareId': sh_key, 'references': []}))]:
    st, d = call(exp_pub); ok(f'expired: {name} -> 410', st == 410 and isinstance(d, dict) and d.get('code') == 'SHARE_EXPIRED', str((st, d))[:200])
st, raw = exp_pub.get(url[len('/api/'):]); ok('expired: image URL already issued no longer works (410)', st == 410, str(st))
st, d = o.post('shares/for-page', {'pageId': pid}); ok('signed-in user still sees the share', st == 200)
# preview (og:title) does not reveal a title
st, html = exp_pub.get(f'share/{sh_key}/p/geheim-eltern-{pslug}', base='http://localhost:3000/')
ok('preview without title and with noindex', st == 200 and b'Geheim Eltern' not in html and b'noindex' in html, str(html[:300]))
st, d = o.post('share-guard/update', {'shareId': sh_id, 'expiresAt': None}); ok('expiry removed', st == 200 and d['data']['expiresAt'] is None)
st, d = page_info(S(), pslug); ok('readable again after removal', st == 200)

# --- level 2: password
PWD = 'geheimes-passwort'
st, d = o.post('share-guard/update', {'shareId': sh_id, 'password': PWD}); ok('password set', st == 200 and d['data']['hasPassword'] is True and PWD not in json.dumps(d), str(d))
h = q(f"select password_hash from libredoc_share_settings where share_id='{sh_id}'"); ok('password stored as bcrypt hash', h.startswith('$2') and PWD not in h)
guest = S()
for name, call in [('page-info', lambda c: page_info(c, pslug)), ('tree', lambda c: c.post('shares/tree', {'shareId': sh_key})),
                   ('info', lambda c: c.post('shares/info', {'shareId': sh_key})), ('share-search', lambda c: c.post('search/share-search', {'shareId': sh_key, 'query': 'Geheim'}))]:
    st, d = call(guest); ok(f'with password: {name} without unlock -> 403', st == 403 and d.get('code') == 'SHARE_PASSWORD_REQUIRED' and d.get('shareId') == sh_id and 'Geheimtext' not in json.dumps(d), str((st, d))[:200])
st, d = page_info(guest, cslug); ok('subpage with its own unprotected share is still protected (strictest applies)', st == 403 and d.get('shareId') == sh_id, str((st, d))[:200])
st, raw = guest.get(url[len('/api/'):]); ok('image without unlock -> 403', st == 403, str(st))
st, html = guest.get(f'share/{sh_key}/p/geheim-eltern-{pslug}', base='http://localhost:3000/')
ok('preview without title', st == 200 and b'Geheim Eltern' not in html and b'noindex' in html)

st, d = guest.post('share-guard/unlock', {'shareId': sh_id, 'password': 'falsch-falsch'}); ok('wrong password -> 403 (SHARE_PASSWORD_INVALID)', st == 403 and d.get('code') == 'SHARE_PASSWORD_INVALID', str((st, d)))
ok('no cookie for wrong password', not guest.cookie_names() or all(not n.startswith('libredoc_share_') for n in guest.cookie_names()))
st, d = page_info(guest, pslug); ok('still locked', st == 403)
st, d = guest.post('share-guard/unlock', {'shareId': sh_key, 'password': PWD}); ok('correct password (key instead of ID) -> 200', st == 200 and d['data']['ok'] is True, str((st, d)))
cookie = [c for c in guest.cj if c.name == f'libredoc_share_{sh_id}']; ok('cookie set: httpOnly, path /', len(cookie) == 1 and cookie[0].has_nonstandard_attr('HttpOnly') and cookie[0].path == '/', str(cookie))
st, d = page_info(guest, pslug); ok('readable after unlock', st == 200 and 'Geheimtext' in json.dumps(d), str((st, d))[:200])
st, d = page_info(guest, cslug); ok('subpage readable after unlock', st == 200, str((st, d))[:200])
st, d = guest.post('shares/tree', {'shareId': sh_key}); ok('tree readable after unlock', st == 200)
url = public_img(guest); st, raw = guest.get(url[len('/api/'):]); ok('image retrievable after unlock', st == 200 and raw[:4] == b'\x89PNG', str(st))
st, raw = S().get(url[len('/api/'):]); ok('same image URL without cookie stays locked (403)', st == 403, str(st))

# cookie no longer valid after password change
st, d = o.post('share-guard/update', {'shareId': sh_id, 'password': 'ganz-neues-passwort'}); ok('password changed', st == 200)
st, d = page_info(guest, pslug); ok('old unlock invalid after password change', st == 403, str((st, d))[:100])
# forged cookie
fake = S(); import http.cookiejar as hc
fake.cj.set_cookie(hc.Cookie(0, f'libredoc_share_{sh_id}', f'{int(time.time()*1000)+3600000}.abcdef', None, False, 'localhost', False, False, '/', True, False, None, False, None, None, {}))
st, d = page_info(fake, pslug); ok('forged cookie is rejected', st == 403)

# failed attempts limited per share
st, d = o.post('share-guard/update', {'shareId': sh_id, 'password': PWD}); ok('password reset', st == 200)
sh(DC + 'redis redis-cli flushall'); time.sleep(1)
lockclient = S(); codes = []; msgs = []
clear_ip = lambda: sh(DC + "redis sh -c \"redis-cli --scan --pattern 'throttle:*' | xargs -r redis-cli del\" >/dev/null")
for i in range(35):
    if i % 8 == 0: clear_ip()  # per IP the throttle applies first (10/min); here it is about the per-share lock
    st, d = lockclient.post('share-guard/unlock', {'shareId': sh_id, 'password': f'falsch-{i}-falsch'}); codes.append(st); msgs.append(str(d))
ok('after many failed attempts: per-share lock (429, not the IP throttle)', any(c == 429 and 'wrong passwords' in m for c, m in zip(codes, msgs)), str(list(zip(codes, msgs))[-4:]))
clear_ip()
st, d = lockclient.post('share-guard/unlock', {'shareId': sh_id, 'password': PWD}); ok('even the correct password is blocked duringd der Sperre abgewiesen (429)', st == 429 and 'wrong passwords' in str(d), str((st, d)))
sh(DC + 'redis redis-cli flushall'); time.sleep(1)

# --- audit
ev = q("select event from audit where resource_type='share' order by created_at").split('\n')
ok('audit: share.updated, share.unlock_failed', 'share.updated' in ev and 'share.unlock_failed' in ev, str(ev))
au = q("select coalesce(changes::text,'') || coalesce(metadata::text,'') from audit where event='share.updated'")
ok('audit contains no password', PWD not in au and 'ganz-neues' not in au and '$2' not in au)

# --- removing the password / deleting the share cleans up
st, d = o.post('share-guard/update', {'shareId': sh_id, 'password': None}); ok('password removed', st == 200 and d['data']['hasPassword'] is False)
ok('row without expiry and password removed', q(f"select count(*) from libredoc_share_settings where share_id='{sh_id}'") == '0')
st, d = o.post('share-guard/update', {'shareId': sh_id, 'password': PWD}); st, d = o.post('shares/delete', {'shareId': sh_id})
ok('deleting the share removes the settings', q(f"select count(*) from libredoc_share_settings where share_id='{sh_id}'") == '0')

# --- non-editor
q("delete from users where email='sg1@sg.test'")
o.post('workspace/invites/create', {'emails': ['sg1@sg.test'], 'role': 'member', 'groupIds': []})
iid = q("select id from workspace_invitations where email='sg1@sg.test'"); tok = q("select token from workspace_invitations where email='sg1@sg.test'")
u = S(); st, d = u.post('workspace/invites/accept', {'invitationId': iid, 'name': 'sg1', 'password': 'passwort-zwoelf-12', 'token': tok}); u.post('auth/login', {'email': 'sg1@sg.test', 'password': 'passwort-zwoelf-12'})
st, d = u.post('share-guard/update', {'shareId': ch_id, 'password': PWD}); ok('person without edit right may not changen (403)', st in (403, 404), str((st, d)))

# --- clean up
q("delete from spaces where slug='sgtest'"); q("delete from users where email='sg1@sg.test'")
print('ALL OK')
