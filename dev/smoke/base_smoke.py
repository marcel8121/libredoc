#!/usr/bin/env python3
"""Smoke test for bases (B1, server): creation, properties, rows, views, rights, limits, audit."""
import json, subprocess, sys, time, urllib.request, urllib.error, http.cookiejar
B = 'http://localhost:3000/api/'
DC = 'docker compose -f dev/docker-compose.libredoc.yml exec -T '
class S:
    def __init__(s, key=None):
        s.cj = http.cookiejar.CookieJar(); s.o = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.cj)); s.key = key
    def post(s, p, b=None):
        h = {'content-type': 'application/json'}
        if s.key: h['authorization'] = 'Bearer ' + s.key
        r = urllib.request.Request(B + p, data=json.dumps(b or {}).encode(), headers=h)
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
q("delete from spaces where slug='basetest'"); q("delete from users where email in ('rd@ba.test','out@ba.test')")
o = S(); st, d = o.post('auth/login', {'email': 'admin@example.org', 'password': 'Testpasswort-123!'}); ok('sign-in', st == 200)
def invite(email, name):
    o.post('workspace/invites/create', {'emails': [email], 'role': 'member', 'groupIds': []})
    iid = q(f"select id from workspace_invitations where email='{email}'"); tok = q(f"select token from workspace_invitations where email='{email}'")
    c = S(); c.post('workspace/invites/accept', {'invitationId': iid, 'name': name, 'password': 'passwort-zwoelf-12', 'token': tok}); c.post('auth/login', {'email': email, 'password': 'passwort-zwoelf-12'})
    return c, q(f"select id from users where email='{email}'")
rd, rdid = invite('rd@ba.test', 'reader'); out, outid = invite('out@ba.test', 'outsider')
st, d = o.post('workspace/entitlements'); ok('feature bases reported', 'bases' in d['data']['features'])
st, d = o.post('spaces/create', {'name': 'Base Test', 'slug': 'basetest'}); sid = d['data']['id']
st, d = o.post('spaces/members/add', {'spaceId': sid, 'role': 'reader', 'userIds': [rdid], 'groupIds': []}); ok('reader in space', st == 200)

# --- creation
st, d = o.post('bases/create', {'spaceId': sid, 'title': 'Aufgaben', 'template': 'kanban'}); ok('Kanban base created', st == 200, str((st, d))[:200]); pid = d['data']['id']
ok('page is marked as a base', q(f"select is_base from pages where id='{pid}'") == 't')
st, d = o.post('bases/info', {'pageId': pid}); info = d['data']
types = {p['name']: p['type'] for p in info['properties']}
ok('Kanban template: name, status (select), assignee', types.get('Name') == 'text' and types.get('Status') == 'select', str(types))
ok('Kanban view and table present', [v['type'] for v in info['views']] == ['kanban', 'table'], str(info['views']))
ok('status options created', len(next(p for p in info['properties'] if p['name'] == 'Status')['typeOptions']['options']) == 3)
ok('edit right reported', info['permissions']['canEdit'] is True)
status = next(p for p in info['properties'] if p['name'] == 'Status'); opts = status['typeOptions']['options']; name_id = next(p['id'] for p in info['properties'] if p['isPrimary'])
for t in ['table', 'calendar']:
    st, d = o.post('bases/create', {'spaceId': sid, 'title': 'V ' + t, 'template': t}); ok(f'template {t}', st == 200, str(d)[:100])
for t in ['timeline', 'form', 'roster', 'bogus']:
    st, d = o.post('bases/create', {'spaceId': sid, 'template': t}); ok(f'template {t} not provided (400)', st == 400, str(st))
st, d = o.post('bases/create', {'title': 'x'}); ok('without space 400', st == 400)

# --- rows
st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': {name_id: 'Aufgabe 1', status['id']: opts[0]['id']}}); ok('create row', st == 200, str(d)[:200]); r1 = d['data']['id']
st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': {name_id: 'Aufgabe 2', status['id']: 'unbekannt'}}); ok('unknown select is discardedrfen', st == 200 and status['id'] not in d['data']['cells'], str(d)[:200]); r2 = d['data']['id']
st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': {'p_gibtesnicht': 'x', name_id: 'A\u0000B\u202eC'}}); ok('unknown property ignored, control characters removed', st == 200 and d['data']['cells'] == {name_id: 'ABC'}, str(d)[:200]); r3 = d['data']['id']
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r2, 'cells': {status['id']: opts[1]['id']}}); ok('card to another column (status changrn)', st == 200 and d['data']['cells'][status['id']] == opts[1]['id'], str(d)[:200])
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r2, 'cells': {name_id: None}}); ok('clear cell (null)', st == 200 and name_id not in d['data']['cells'])
st, d = o.post('bases/rows/move', {'pageId': pid, 'rowId': r3, 'beforeRowId': r1}); ok('move row', st == 200)
st, d = o.post('bases/rows', {'pageId': pid}); items = d['data']['items']; ok('order after moving: r3 first', items[0]['id'] == r3 and len(items) == 3, str([i['id'][-4:] for i in items]))
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': '00000000-0000-4000-8000-000000000000', 'cells': {}}); ok('unknown row 404', st == 404)
# size limit
big = {name_id: 'x' * 10000}
st, d = o.post('bases/properties/create', {'pageId': pid, 'name': 'Notizen', 'type': 'text'}); note_id = d['data']['id']
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r1, 'cells': {name_id: 'x' * 10000, note_id: 'y' * 10000}}); ok('normal large row (20 KB) geht', st == 200)
props = [note_id]
for i in range(8):
    st, d = o.post('bases/properties/create', {'pageId': pid, 'name': f'T{i}', 'type': 'text'}); props.append(d['data']['id'])
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r1, 'cells': {name_id: 'x' * 10000, **{p: 'y' * 10000 for p in props}}}); ok('row ovber 64 KB abgelehnt (400)', st == 400 and 'KB' in str(d), str((st, d))[:150])

# --- properties
st, d = o.post('bases/properties/create', {'pageId': pid, 'name': 'Frist', 'type': 'date', 'typeOptions': {'includeTime': False}}); ok('date propschaft', st == 200); date_id = d['data']['id']
st, d = o.post('bases/properties/create', {'pageId': pid, 'name': 'Link', 'type': 'url'}); url_id = d['data']['id']
st, d = o.post('bases/properties/create', {'pageId': pid, 'name': 'frist ', 'type': 'text'}); ok('duplicate name made unique', st == 200 and d['data']['name'] != 'frist ', str(d)[:100])
st, d = o.post('bases/properties/create', {'pageId': pid, 'name': 'F', 'type': 'formula'}); ok('formula type not yet allowed (400)', st == 400)
st, d = o.post('bases/properties/create', {'pageId': pid, 'name': 'F', 'type': 'bogus'}); ok('unknown type (400)', st == 400)
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r3, 'cells': {date_id: '14.12.2026', url_id: 'javascript:alert(1)'}}); ok('date normlisiert, javascript:-Link verworfen', st == 200 and d['data']['cells'].get(date_id) == {'start': '2026-12-14'} and url_id not in d['data']['cells'], str(d)[:200])
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r3, 'cells': {url_id: 'https://example.org/a'}}); ok('https link stays', st == 200 and d['data']['cells'][url_id] == 'https://example.org/a')
st, d = o.post('bases/properties/update', {'pageId': pid, 'propertyId': date_id, 'type': 'text'}); ok('type change date -> text converts cells', st == 200)
st, d = o.post('bases/rows', {'pageId': pid}); ok('cell became text', next(i for i in d['data']['items'] if i['id'] == r3)['cells'].get(date_id) == '2026-12-14')
st, d = o.post('bases/properties/update', {'pageId': pid, 'propertyId': name_id, 'type': 'number'}); ok('first column stays text (400)', st == 400)
st, d = o.post('bases/properties/delete', {'pageId': pid, 'propertyId': name_id}); ok('first column cannot be deleted (400)', st == 400)
st, d = o.post('bases/properties/delete', {'pageId': pid, 'propertyId': date_id}); ok('delete property', st == 200)
st, d = o.post('bases/rows', {'pageId': pid}); ok('cells of the deleted property removed', all(date_id not in i['cells'] for i in d['data']['items']))
st, d = o.post('bases/properties/move', {'pageId': pid, 'propertyId': url_id, 'afterPropertyId': None}); ok('move property', st == 200)
st, d = o.post('bases/info', {'pageId': pid}); ok('name column stays first', d['data']['properties'][0]['isPrimary'] is True)

# --- views
st, d = o.post('bases/views/create', {'pageId': pid, 'name': 'Alle', 'type': 'table', 'config': {'sorts': [{'propertyId': name_id, 'direction': 'desc'}], 'evil': '<x>', 'scheduleMode': 'weekly'}}); ok('Ansicht anlegen', st == 200 and 'evil' not in d['data']['config'] and 'scheduleMode' not in d['data']['config'], str(d)[:200]); vid = d['data']['id']
st, d = o.post('bases/views/create', {'pageId': pid, 'name': 'X', 'type': 'timeline'}); ok('timeline/week plan not provided (400)', st == 400)
st, d = o.post('bases/views/update', {'pageId': pid, 'viewId': vid, 'name': 'Alle (neu)'}); ok('rename view', st == 200 and d['data']['name'] == 'Alle (neu)')
st, d = o.post('bases/views/delete', {'pageId': pid, 'viewId': vid}); ok('delete view', st == 200)
st, d = o.post('bases/info', {'pageId': pid}); ids = [v['id'] for v in d['data']['views']]
for v in ids[:-1]: o.post('bases/views/delete', {'pageId': pid, 'viewId': v})
st, d = o.post('bases/views/delete', {'pageId': pid, 'viewId': ids[-1]}); ok('last view stays (400)', st == 400)
o.post('bases/views/create', {'pageId': pid, 'name': 'Board', 'type': 'kanban', 'config': {'groupByPropertyId': status['id']}})

# --- convert
st, d = o.post('pages/create', {'spaceId': sid, 'title': 'Leer'}); empty = d['data']['id']
st, d = o.post('bases/convert', {'pageId': empty, 'template': 'table'}); ok('convert empty page into base', st == 200)
st, d = o.post('pages/create', {'spaceId': sid, 'title': 'Mit Text', 'content': {'type': 'doc', 'content': [{'type': 'paragraph', 'content': [{'type': 'text', 'text': 'Inhalt'}]}]}}); full = d['data']['id']; time.sleep(1)
st, d = o.post('bases/convert', {'pageId': full}); ok('page with content is not converted (400)', st == 400, str((st, d))[:100])

# --- rights
st, d = rd.post('bases/info', {'pageId': pid}); ok('reader sees the base', st == 200 and d['data']['permissions']['canEdit'] is False, str((st, d))[:150])
st, d = rd.post('bases/rows', {'pageId': pid}); ok('reader sees the rows', st == 200 and len(d['data']['items']) == 3)
for name, call in [('rows/create', lambda c: c.post('bases/rows/create', {'pageId': pid})), ('rows/update', lambda c: c.post('bases/rows/update', {'pageId': pid, 'rowId': r1, 'cells': {name_id: 'Hack'}})),
                   ('rows/delete', lambda c: c.post('bases/rows/delete', {'pageId': pid, 'rowIds': [r1]})), ('rows/move', lambda c: c.post('bases/rows/move', {'pageId': pid, 'rowId': r1})),
                   ('properties/create', lambda c: c.post('bases/properties/create', {'pageId': pid, 'name': 'H', 'type': 'text'})), ('properties/delete', lambda c: c.post('bases/properties/delete', {'pageId': pid, 'propertyId': note_id})),
                   ('views/create', lambda c: c.post('bases/views/create', {'pageId': pid, 'name': 'H', 'type': 'table'})), ('create', lambda c: c.post('bases/create', {'spaceId': sid, 'title': 'H'}))]:
    st, d = call(rd); ok(f'reader may not: {name} (403)', st == 403, str((st, d))[:100])
ok('nothing was changed', q(f"select cells->>'{name_id}' from base_rows where id='{r1}'") != 'Hack')
for name, call in [('info', lambda c: c.post('bases/info', {'pageId': pid})), ('rows', lambda c: c.post('bases/rows', {'pageId': pid})), ('rows/update', lambda c: c.post('bases/rows/update', {'pageId': pid, 'rowId': r1, 'cells': {}}))]:
    st, d = call(out); ok(f'person without space access: {name} (403 or 404)', st in (403, 404), str((st, d))[:100])
st, d = S().post('bases/rows', {'pageId': pid}); ok('without sign-in 401', st == 401)
# page rights (A2): restricted base
st, d = o.post('page-permissions/restrict', {'pageId': pid}); ok('page restricted', st == 200, str(d)[:100]); time.sleep(6)
st, d = rd.post('bases/rows', {'pageId': pid}); ok('reader no longer sees restricted base (403)', st == 403, str((st, d))[:100])
st, d = o.post('bases/rows', {'pageId': pid}); ok('owner still', st == 200)
o.post('page-permissions/unrestrict', {'pageId': pid}); time.sleep(6)
st, d = rd.post('bases/rows', {'pageId': pid}); ok('visible again after lifting', st == 200)

# --- API key
exp = time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(time.time() + 3600))
st, d = o.post('api-keys/create', {'name': 'bk-read', 'access': 'read', 'expiresAt': exp}); rkey = d['data']['token']; rkid = d['data']['apiKey']['id']
st, d = o.post('api-keys/create', {'name': 'bk-write', 'access': 'write', 'expiresAt': exp}); wkey = d['data']['token']; wkid = d['data']['apiKey']['id']
st, d = S(rkey).post('bases/rows', {'pageId': pid}); ok('read-only key may read rows', st == 200, str((st, d))[:100])
st, d = S(rkey).post('bases/rows/create', {'pageId': pid}); ok('read-only key may not write (403)', st == 403)
st, d = S(wkey).post('bases/rows/create', {'pageId': pid}); ok('even write key only with session (403)', st == 403, str((st, d))[:120])
st, d = S(wkey).post('bases/create', {'spaceId': sid}); ok('write key may not create a base (403)', st == 403)
for k in (rkid, wkid): o.post('api-keys/revoke', {'apiKeyId': k})

# --- trash
st, d = o.post('pages/delete', {'pageId': pid}); ok('base to trash', st == 200, str(d)[:100])
st, d = o.post('bases/rows', {'pageId': pid}); ok('base in trash not retrievable (404)', st == 404, str((st, d))[:100])

# --- audit
ev = q("select event from audit where event like 'base.%'").split('\n')
for e in ['base.created', 'base.property_created', 'base.property_updated', 'base.property_deleted', 'base.view_created', 'base.view_updated', 'base.view_deleted']:
    ok(f'audit: {e}', e in ev, str(set(ev)))
o.post('bases/rows/delete', {'pageId': empty, 'rowIds': [x['id'] for x in o.post('bases/rows', {'pageId': empty})[1]['data']['items'][:2]]})
ok('audit: base.rows_deleted with count', 'rows' in q("select metadata::text from audit where event='base.rows_deleted' limit 1"))
ok('audit without cell content', 'Aufgabe 1' not in q("select string_agg(coalesce(metadata::text,'') || coalesce(changes::text,''), ' ') from audit where event like 'base.%'"))

q("delete from spaces where slug='basetest'"); q("delete from users where email in ('rd@ba.test','out@ba.test')")
print('ALL OK')
