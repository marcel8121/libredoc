#!/usr/bin/env python3
"""Rauchtest: Base duplizieren / in anderen Bereich kopieren (Eigenschaften, Ansichten, Zeilen, eingebettete Bases, Rechte)."""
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
qin = lambda s: subprocess.run(DC + 'db psql -U libredoc -d libredoc -At -f -', shell=True, input=s, capture_output=True, text=True).stdout.strip()
sh(DC + 'redis redis-cli flushall'); time.sleep(1)
q("delete from spaces where slug in ('duptest','duptest2')"); q("delete from users where email='rd@du.test'")
o = S(); st, d = o.post('auth/login', {'email': 'admin@example.org', 'password': 'Testpasswort-123!'}); ok('Anmeldung', st == 200)
adminid = q("select id from users where email='admin@example.org'")
o.post('workspace/invites/create', {'emails': ['rd@du.test'], 'role': 'member', 'groupIds': []})
iid = q("select id from workspace_invitations where email='rd@du.test'"); tok = q("select token from workspace_invitations where email='rd@du.test'")
rd = S(); rd.post('workspace/invites/accept', {'invitationId': iid, 'name': 'reader', 'password': 'passwort-zwoelf-12', 'token': tok}); rd.post('auth/login', {'email': 'rd@du.test', 'password': 'passwort-zwoelf-12'})
rdid = q("select id from users where email='rd@du.test'")
st, d = o.post('spaces/create', {'name': 'Dup Test', 'slug': 'duptest'}); sid = d['data']['id']
st, d = o.post('spaces/create', {'name': 'Dup Test 2', 'slug': 'duptest2'}); sid2 = d['data']['id']
o.post('spaces/members/add', {'spaceId': sid, 'role': 'reader', 'userIds': [rdid], 'groupIds': []})

# --- Quelle aufbauen
st, d = o.post('bases/create', {'spaceId': sid, 'title': 'Quelle', 'template': 'kanban'}); pid = d['data']['id']
st, d = o.post('bases/info', {'pageId': pid}); info = d['data']
name_id = next(p['id'] for p in info['properties'] if p['isPrimary']); status = next(p for p in info['properties'] if p['name'] == 'Status'); opt = status['typeOptions']['options'][0]['id']
st, d = o.post('bases/properties/create', {'pageId': pid, 'name': 'Frist', 'type': 'date'}); date_id = d['data']['id']
st, d = o.post('bases/properties/create', {'pageId': pid, 'name': 'Weg', 'type': 'text'}); gone_prop = d['data']['id']
rows = []
for i in range(4):
    st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': {name_id: f'Aufgabe {i}', status['id']: opt, date_id: '2026-12-24'}}); rows.append(d['data']['id'])
st, d = o.post('bases/rows/delete', {'pageId': pid, 'rowIds': [rows[3]]}); ok('Eine Zeile geloescht (Papierkorb)', st == 200, str((st, d))[:100])
st, d = o.post('bases/properties/delete', {'pageId': pid, 'propertyId': gone_prop}); ok('Eine Eigenschaft geloescht', st == 200, str((st, d))[:100])
st, d = o.post('bases/views/create', {'pageId': pid, 'name': 'Kalender', 'type': 'calendar', 'config': {'datePropertyId': date_id}}); ok('Kalenderansicht', st == 200, str(d)[:100])
src_props = int(q(f"select count(*) from base_properties where page_id='{pid}' and deleted_at is null"))
src_rows = int(q(f"select count(*) from base_rows where page_id='{pid}' and deleted_at is null"))
src_views = int(q(f"select count(*) from base_views where page_id='{pid}'"))
ok('Quelle: 3 Zeilen, Ansichten und Eigenschaften', src_rows == 3 and src_views >= 2 and src_props >= 4, str((src_props, src_rows, src_views)))
# Gastfreigabe einer Ansicht (darf nie kopiert werden)
vid = q(f"select id from base_views where page_id='{pid}' limit 1")
q(f"insert into base_view_shares (view_id, page_id, key, access, workspace_id, creator_id) select '{vid}', '{pid}', 'dupsharekey1', 'view', workspace_id, '{adminid}' from base_views where id='{vid}'")

# --- Duplizieren im selben Bereich
st, d = o.post('pages/duplicate', {'pageId': pid}); ok('Duplizieren', st == 200, str((st, d))[:200]); dup = d['data']; did = dup['id']
ok('Antwort meldet: ist eine Base', dup.get('isBase') is True, str(dup)[:200])
ok('Kopie ist als Base markiert, Titel "Copy of"', q(f"select is_base from pages where id='{did}'") == 't' and q(f"select title from pages where id='{did}'").startswith('Copy of'))
ok('Eigenschaften kopiert (gleiche IDs, ohne geloeschte)', q(f"select count(*) from base_properties where page_id='{did}'") == str(src_props) and q(f"select count(*) from base_properties n join base_properties o on o.id=n.id and o.page_id='{pid}' and o.deleted_at is null where n.page_id='{did}'") == str(src_props))
ok('Geloeschte Eigenschaft nicht kopiert', q(f"select count(*) from base_properties where page_id='{did}' and id='{gone_prop}'") == '0')
ok('Zeilen kopiert, geloeschte nicht, neue IDs', q(f"select count(*) from base_rows where page_id='{did}'") == '3' and q(f"select count(*) from base_rows n join base_rows o on o.id=n.id and o.page_id='{pid}' where n.page_id='{did}'") == '0')
ok('Zellwerte identisch', q(f"select count(*) from base_rows n join base_rows o on o.cells=n.cells and o.position=n.position where n.page_id='{did}' and o.page_id='{pid}' and o.deleted_at is null") == '3')
ok('Ersteller der Kopie ist die kopierende Person', q(f"select count(*) from base_rows where page_id='{did}' and creator_id='{adminid}'") == '3')
ok('Ansichten kopiert (neue IDs), Einstellungen gleich', q(f"select count(*) from base_views where page_id='{did}'") == str(src_views) and q(f"select count(*) from base_views n join base_views o on o.config=n.config and o.name=n.name and o.id<>n.id where n.page_id='{did}' and o.page_id='{pid}'") == str(src_views))
ok('Gastfreigabe nicht kopiert', q(f"select count(*) from base_view_shares where page_id='{did}'") == '0' and q("select count(*) from base_view_shares where key='dupsharekey1'") == '1')
st, d = o.post('bases/info', {'pageId': did}); ok('Kopie ist ueber die API als Base lesbar', st == 200 and len(d['data']['properties']) == src_props and d['data']['permissions']['canEdit'], str((st, d))[:150])
st, d = o.post('bases/rows', {'pageId': did}); ok('Zeilen der Kopie lesbar', st == 200 and len(d['data']['items']) == 3)
# Unabhaengigkeit
crow = d['data']['items'][0]['id']
o.post('bases/rows/update', {'pageId': did, 'rowId': crow, 'cells': {name_id: 'NUR KOPIE'}})
ok('Aenderung an der Kopie veraendert das Original nicht', q(f"select count(*) from base_rows where page_id='{pid}' and cells::text like '%NUR KOPIE%'") == '0')
o.post('bases/rows/delete', {'pageId': pid, 'rowIds': [rows[0]]})
ok('Loeschen im Original veraendert die Kopie nicht', q(f"select count(*) from base_rows where page_id='{did}' and deleted_at is null") == '3')

# --- Kopie in anderen Bereich
st, d = o.post('pages/duplicate', {'pageId': pid, 'spaceId': sid2}); ok('In anderen Bereich kopieren', st == 200, str((st, d))[:150]); cid = d['data']['id']
ok('Kopie liegt im anderen Bereich, Base mit Zeilen', q(f"select space_id from pages where id='{cid}'") == sid2 and q(f"select is_base from pages where id='{cid}'") == 't' and q(f"select count(*) from base_rows where page_id='{cid}'") == '2')

# --- Rechte
st, d = rd.post('pages/duplicate', {'pageId': pid}); ok('Leser darf nicht duplizieren (403)', st == 403, str((st, d))[:100])
ok('Es wurde nichts kopiert', q(f"select count(*) from pages where title like 'Copy of Quelle%' and space_id='{sid}'") == '1')
st, d = S().post('pages/duplicate', {'pageId': pid}); ok('Ohne Anmeldung 401', st == 401)

# --- Eingebettete Base in einer Seite
st, d = o.post('pages/create', {'spaceId': sid, 'title': 'Host'}); host = d['data']['id']
st, d = o.post('bases/create', {'spaceId': sid, 'parentPageId': host, 'title': 'Eingebettet', 'template': 'table'}); emb = d['data']['id']
st, d = o.post('bases/info', {'pageId': emb}); eprop = next(p['id'] for p in d['data']['properties'] if p['isPrimary'])
o.post('bases/rows/create', {'pageId': emb, 'cells': {eprop: 'Eingebettete Zeile'}})
doc = json.dumps({'type': 'doc', 'content': [{'type': 'paragraph', 'content': [{'type': 'text', 'text': 'Vor der Base'}]}, {'type': 'base', 'attrs': {'pageId': emb}}]})
qin(f"update pages set content='{doc}'::jsonb where id='{host}' returning 1")
ok('Quellseite enthaelt den Baustein', emb in q(f"select content::text from pages where id='{host}'"))
st, d = o.post('pages/duplicate', {'pageId': host}); ok('Seite mit eingebetteter Base duplizieren', st == 200, str((st, d))[:150]); hid = d['data']['id']
child = q(f"select id from pages where parent_page_id='{hid}' and is_base")
ok('Eingebettete Base wurde mitkopiert (mit Zeile)', len(child) == 36 and child != emb and q(f"select count(*) from base_rows where page_id='{child}'") == q(f"select count(*) from base_rows where page_id='{emb}'") and q(f"select count(*) from base_rows where page_id='{child}' and cells::text like '%Eingebettete Zeile%'") == '1', child)
newcontent = q(f"select content::text from pages where id='{hid}'")
ok('Der Baustein der Kopie zeigt auf die Kopie, nicht auf das Original', child in newcontent and emb not in newcontent, newcontent[:200])

# --- Aufraeumen
q("delete from spaces where slug in ('duptest','duptest2')"); q("delete from users where email='rd@du.test'")
print('ALLES OK')
