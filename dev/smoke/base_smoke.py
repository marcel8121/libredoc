#!/usr/bin/env python3
"""Rauchtest fuer Bases (B1, Server): Anlegen, Eigenschaften, Zeilen, Ansichten, Rechte, Limits, Audit."""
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
o = S(); st, d = o.post('auth/login', {'email': 'admin@example.org', 'password': 'Testpasswort-123!'}); ok('Anmeldung', st == 200)
def invite(email, name):
    o.post('workspace/invites/create', {'emails': [email], 'role': 'member', 'groupIds': []})
    iid = q(f"select id from workspace_invitations where email='{email}'"); tok = q(f"select token from workspace_invitations where email='{email}'")
    c = S(); c.post('workspace/invites/accept', {'invitationId': iid, 'name': name, 'password': 'passwort-zwoelf-12', 'token': tok}); c.post('auth/login', {'email': email, 'password': 'passwort-zwoelf-12'})
    return c, q(f"select id from users where email='{email}'")
rd, rdid = invite('rd@ba.test', 'reader'); out, outid = invite('out@ba.test', 'outsider')
st, d = o.post('workspace/entitlements'); ok('Feature bases gemeldet', 'bases' in d['data']['features'])
st, d = o.post('spaces/create', {'name': 'Base Test', 'slug': 'basetest'}); sid = d['data']['id']
st, d = o.post('spaces/members/add', {'spaceId': sid, 'role': 'reader', 'userIds': [rdid], 'groupIds': []}); ok('Leser im Bereich', st == 200)

# --- Anlegen
st, d = o.post('bases/create', {'spaceId': sid, 'title': 'Aufgaben', 'template': 'kanban'}); ok('Kanban-Base angelegt', st == 200, str((st, d))[:200]); pid = d['data']['id']
ok('Seite ist als Base markiert', q(f"select is_base from pages where id='{pid}'") == 't')
st, d = o.post('bases/info', {'pageId': pid}); info = d['data']
types = {p['name']: p['type'] for p in info['properties']}
ok('Kanban-Vorlage: Name, Status (Auswahl), Zustaendig', types.get('Name') == 'text' and types.get('Status') == 'select', str(types))
ok('Kanban-Ansicht und Tabelle vorhanden', [v['type'] for v in info['views']] == ['kanban', 'table'], str(info['views']))
ok('Status-Optionen angelegt', len(next(p for p in info['properties'] if p['name'] == 'Status')['typeOptions']['options']) == 3)
ok('Bearbeitungsrecht gemeldet', info['permissions']['canEdit'] is True)
status = next(p for p in info['properties'] if p['name'] == 'Status'); opts = status['typeOptions']['options']; name_id = next(p['id'] for p in info['properties'] if p['isPrimary'])
for t in ['table', 'calendar']:
    st, d = o.post('bases/create', {'spaceId': sid, 'title': 'V ' + t, 'template': t}); ok(f'Vorlage {t}', st == 200, str(d)[:100])
for t in ['timeline', 'form', 'roster', 'bogus']:
    st, d = o.post('bases/create', {'spaceId': sid, 'template': t}); ok(f'Vorlage {t} nicht vorgesehen (400)', st == 400, str(st))
st, d = o.post('bases/create', {'title': 'x'}); ok('Ohne Bereich 400', st == 400)

# --- Zeilen
st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': {name_id: 'Aufgabe 1', status['id']: opts[0]['id']}}); ok('Zeile anlegen', st == 200, str(d)[:200]); r1 = d['data']['id']
st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': {name_id: 'Aufgabe 2', status['id']: 'unbekannt'}}); ok('Unbekannte Auswahl wird verworfen', st == 200 and status['id'] not in d['data']['cells'], str(d)[:200]); r2 = d['data']['id']
st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': {'p_gibtesnicht': 'x', name_id: 'A\u0000B\u202eC'}}); ok('Unbekannte Eigenschaft ignoriert, Steuerzeichen entfernt', st == 200 and d['data']['cells'] == {name_id: 'ABC'}, str(d)[:200]); r3 = d['data']['id']
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r2, 'cells': {status['id']: opts[1]['id']}}); ok('Karte in andere Spalte (Status aendern)', st == 200 and d['data']['cells'][status['id']] == opts[1]['id'], str(d)[:200])
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r2, 'cells': {name_id: None}}); ok('Zelle leeren (null)', st == 200 and name_id not in d['data']['cells'])
st, d = o.post('bases/rows/move', {'pageId': pid, 'rowId': r3, 'beforeRowId': r1}); ok('Zeile verschieben', st == 200)
st, d = o.post('bases/rows', {'pageId': pid}); items = d['data']['items']; ok('Reihenfolge nach Verschieben: r3 zuerst', items[0]['id'] == r3 and len(items) == 3, str([i['id'][-4:] for i in items]))
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': '00000000-0000-4000-8000-000000000000', 'cells': {}}); ok('Unbekannte Zeile 404', st == 404)
# Groessenlimit
big = {name_id: 'x' * 10000}
st, d = o.post('bases/properties/create', {'pageId': pid, 'name': 'Notizen', 'type': 'text'}); note_id = d['data']['id']
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r1, 'cells': {name_id: 'x' * 10000, note_id: 'y' * 10000}}); ok('Normale grosse Zeile (20 KB) geht', st == 200)
props = [note_id]
for i in range(8):
    st, d = o.post('bases/properties/create', {'pageId': pid, 'name': f'T{i}', 'type': 'text'}); props.append(d['data']['id'])
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r1, 'cells': {name_id: 'x' * 10000, **{p: 'y' * 10000 for p in props}}}); ok('Zeile ueber 64 KB abgelehnt (400)', st == 400 and 'KB' in str(d), str((st, d))[:150])

# --- Eigenschaften
st, d = o.post('bases/properties/create', {'pageId': pid, 'name': 'Frist', 'type': 'date', 'typeOptions': {'includeTime': False}}); ok('Datum-Eigenschaft', st == 200); date_id = d['data']['id']
st, d = o.post('bases/properties/create', {'pageId': pid, 'name': 'Link', 'type': 'url'}); url_id = d['data']['id']
st, d = o.post('bases/properties/create', {'pageId': pid, 'name': 'frist ', 'type': 'text'}); ok('Doppelter Name wird eindeutig gemacht', st == 200 and d['data']['name'] != 'frist ', str(d)[:100])
st, d = o.post('bases/properties/create', {'pageId': pid, 'name': 'F', 'type': 'formula'}); ok('Formel-Typ noch nicht erlaubt (400)', st == 400)
st, d = o.post('bases/properties/create', {'pageId': pid, 'name': 'F', 'type': 'bogus'}); ok('Unbekannter Typ (400)', st == 400)
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r3, 'cells': {date_id: '14.12.2026', url_id: 'javascript:alert(1)'}}); ok('Datum normalisiert, javascript:-Link verworfen', st == 200 and d['data']['cells'].get(date_id) == {'start': '2026-12-14'} and url_id not in d['data']['cells'], str(d)[:200])
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r3, 'cells': {url_id: 'https://example.org/a'}}); ok('https-Link bleibt', st == 200 and d['data']['cells'][url_id] == 'https://example.org/a')
st, d = o.post('bases/properties/update', {'pageId': pid, 'propertyId': date_id, 'type': 'text'}); ok('Typwechsel Datum -> Text wandelt Zellen um', st == 200)
st, d = o.post('bases/rows', {'pageId': pid}); ok('Zelle wurde zu Text', next(i for i in d['data']['items'] if i['id'] == r3)['cells'].get(date_id) == '2026-12-14')
st, d = o.post('bases/properties/update', {'pageId': pid, 'propertyId': name_id, 'type': 'number'}); ok('Erste Spalte bleibt Text (400)', st == 400)
st, d = o.post('bases/properties/delete', {'pageId': pid, 'propertyId': name_id}); ok('Erste Spalte nicht loeschbar (400)', st == 400)
st, d = o.post('bases/properties/delete', {'pageId': pid, 'propertyId': date_id}); ok('Eigenschaft loeschen', st == 200)
st, d = o.post('bases/rows', {'pageId': pid}); ok('Zellen der geloeschten Eigenschaft entfernt', all(date_id not in i['cells'] for i in d['data']['items']))
st, d = o.post('bases/properties/move', {'pageId': pid, 'propertyId': url_id, 'afterPropertyId': None}); ok('Eigenschaft verschieben', st == 200)
st, d = o.post('bases/info', {'pageId': pid}); ok('Name-Spalte bleibt vorn', d['data']['properties'][0]['isPrimary'] is True)

# --- Ansichten
st, d = o.post('bases/views/create', {'pageId': pid, 'name': 'Alle', 'type': 'table', 'config': {'sorts': [{'propertyId': name_id, 'direction': 'desc'}], 'evil': '<x>', 'scheduleMode': 'weekly'}}); ok('Ansicht anlegen', st == 200 and 'evil' not in d['data']['config'] and 'scheduleMode' not in d['data']['config'], str(d)[:200]); vid = d['data']['id']
st, d = o.post('bases/views/create', {'pageId': pid, 'name': 'X', 'type': 'timeline'}); ok('Zeitleiste/Wochenplan nicht vorgesehen (400)', st == 400)
st, d = o.post('bases/views/update', {'pageId': pid, 'viewId': vid, 'name': 'Alle (neu)'}); ok('Ansicht umbenennen', st == 200 and d['data']['name'] == 'Alle (neu)')
st, d = o.post('bases/views/delete', {'pageId': pid, 'viewId': vid}); ok('Ansicht loeschen', st == 200)
st, d = o.post('bases/info', {'pageId': pid}); ids = [v['id'] for v in d['data']['views']]
for v in ids[:-1]: o.post('bases/views/delete', {'pageId': pid, 'viewId': v})
st, d = o.post('bases/views/delete', {'pageId': pid, 'viewId': ids[-1]}); ok('Letzte Ansicht bleibt (400)', st == 400)
o.post('bases/views/create', {'pageId': pid, 'name': 'Board', 'type': 'kanban', 'config': {'groupByPropertyId': status['id']}})

# --- Umwandeln
st, d = o.post('pages/create', {'spaceId': sid, 'title': 'Leer'}); empty = d['data']['id']
st, d = o.post('bases/convert', {'pageId': empty, 'template': 'table'}); ok('Leere Seite in Base umwandeln', st == 200)
st, d = o.post('pages/create', {'spaceId': sid, 'title': 'Mit Text', 'content': {'type': 'doc', 'content': [{'type': 'paragraph', 'content': [{'type': 'text', 'text': 'Inhalt'}]}]}}); full = d['data']['id']; time.sleep(1)
st, d = o.post('bases/convert', {'pageId': full}); ok('Seite mit Inhalt wird nicht umgewandelt (400)', st == 400, str((st, d))[:100])

# --- Rechte
st, d = rd.post('bases/info', {'pageId': pid}); ok('Leser sieht die Base', st == 200 and d['data']['permissions']['canEdit'] is False, str((st, d))[:150])
st, d = rd.post('bases/rows', {'pageId': pid}); ok('Leser sieht die Zeilen', st == 200 and len(d['data']['items']) == 3)
for name, call in [('rows/create', lambda c: c.post('bases/rows/create', {'pageId': pid})), ('rows/update', lambda c: c.post('bases/rows/update', {'pageId': pid, 'rowId': r1, 'cells': {name_id: 'Hack'}})),
                   ('rows/delete', lambda c: c.post('bases/rows/delete', {'pageId': pid, 'rowIds': [r1]})), ('rows/move', lambda c: c.post('bases/rows/move', {'pageId': pid, 'rowId': r1})),
                   ('properties/create', lambda c: c.post('bases/properties/create', {'pageId': pid, 'name': 'H', 'type': 'text'})), ('properties/delete', lambda c: c.post('bases/properties/delete', {'pageId': pid, 'propertyId': note_id})),
                   ('views/create', lambda c: c.post('bases/views/create', {'pageId': pid, 'name': 'H', 'type': 'table'})), ('create', lambda c: c.post('bases/create', {'spaceId': sid, 'title': 'H'}))]:
    st, d = call(rd); ok(f'Leser darf nicht: {name} (403)', st == 403, str((st, d))[:100])
ok('Nichts wurde veraendert', q(f"select cells->>'{name_id}' from base_rows where id='{r1}'") != 'Hack')
for name, call in [('info', lambda c: c.post('bases/info', {'pageId': pid})), ('rows', lambda c: c.post('bases/rows', {'pageId': pid})), ('rows/update', lambda c: c.post('bases/rows/update', {'pageId': pid, 'rowId': r1, 'cells': {}}))]:
    st, d = call(out); ok(f'Person ohne Bereichszugang: {name} (403 oder 404)', st in (403, 404), str((st, d))[:100])
st, d = S().post('bases/rows', {'pageId': pid}); ok('Ohne Anmeldung 401', st == 401)
# Seitenrechte (A2): eingeschraenkte Base
st, d = o.post('page-permissions/restrict', {'pageId': pid}); ok('Seite eingeschraenkt', st == 200, str(d)[:100]); time.sleep(6)
st, d = rd.post('bases/rows', {'pageId': pid}); ok('Leser sieht eingeschraenkte Base nicht mehr (403)', st == 403, str((st, d))[:100])
st, d = o.post('bases/rows', {'pageId': pid}); ok('Besitzer weiterhin', st == 200)
o.post('page-permissions/unrestrict', {'pageId': pid}); time.sleep(6)
st, d = rd.post('bases/rows', {'pageId': pid}); ok('Nach Aufheben wieder sichtbar', st == 200)

# --- API-Schluessel
exp = time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(time.time() + 3600))
st, d = o.post('api-keys/create', {'name': 'bk-read', 'access': 'read', 'expiresAt': exp}); rkey = d['data']['token']; rkid = d['data']['apiKey']['id']
st, d = o.post('api-keys/create', {'name': 'bk-write', 'access': 'write', 'expiresAt': exp}); wkey = d['data']['token']; wkid = d['data']['apiKey']['id']
st, d = S(rkey).post('bases/rows', {'pageId': pid}); ok('Nur-Lese-Schluessel darf Zeilen lesen', st == 200, str((st, d))[:100])
st, d = S(rkey).post('bases/rows/create', {'pageId': pid}); ok('Nur-Lese-Schluessel darf nicht schreiben (403)', st == 403)
st, d = S(wkey).post('bases/rows/create', {'pageId': pid}); ok('Auch Schreib-Schluessel nur mit Sitzung (403)', st == 403, str((st, d))[:120])
st, d = S(wkey).post('bases/create', {'spaceId': sid}); ok('Schreib-Schluessel darf keine Base anlegen (403)', st == 403)
for k in (rkid, wkid): o.post('api-keys/revoke', {'apiKeyId': k})

# --- Papierkorb
st, d = o.post('pages/delete', {'pageId': pid}); ok('Base in den Papierkorb', st == 200, str(d)[:100])
st, d = o.post('bases/rows', {'pageId': pid}); ok('Base im Papierkorb nicht abrufbar (404)', st == 404, str((st, d))[:100])

# --- Audit
ev = q("select event from audit where event like 'base.%'").split('\n')
for e in ['base.created', 'base.property_created', 'base.property_updated', 'base.property_deleted', 'base.view_created', 'base.view_updated', 'base.view_deleted']:
    ok(f'Audit: {e}', e in ev, str(set(ev)))
o.post('bases/rows/delete', {'pageId': empty, 'rowIds': [x['id'] for x in o.post('bases/rows', {'pageId': empty})[1]['data']['items'][:2]]})
ok('Audit: base.rows_deleted mit Anzahl', 'rows' in q("select metadata::text from audit where event='base.rows_deleted' limit 1"))
ok('Audit ohne Zelleninhalte', 'Aufgabe 1' not in q("select string_agg(coalesce(metadata::text,'') || coalesce(changes::text,''), ' ') from audit where event like 'base.%'"))

q("delete from spaces where slug='basetest'"); q("delete from users where email in ('rd@ba.test','out@ba.test')")
print('ALLES OK')
