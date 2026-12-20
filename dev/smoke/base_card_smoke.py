#!/usr/bin/env python3
"""Rauchtest fuer Karten einer Datenbank (Kommentare, Checklisten, Etiketten, Anhaenge): Rechte, Grenzen, Audit ohne Inhalt, Aufraeumen."""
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
q("delete from spaces where slug='cardtest'"); q("delete from users where email in ('rd@ca.test','ed@ca.test','out@ca.test')")
o = S(); st, d = o.post('auth/login', {'email': 'admin@example.org', 'password': 'Testpasswort-123!'}); ok('Anmeldung', st == 200)
def invite(email, name):
    o.post('workspace/invites/create', {'emails': [email], 'role': 'member', 'groupIds': []})
    iid = q(f"select id from workspace_invitations where email='{email}'"); tok = q(f"select token from workspace_invitations where email='{email}'")
    c = S(); c.post('workspace/invites/accept', {'invitationId': iid, 'name': name, 'password': 'passwort-zwoelf-12', 'token': tok}); c.post('auth/login', {'email': email, 'password': 'passwort-zwoelf-12'})
    return c, q(f"select id from users where email='{email}'")
rd, rdid = invite('rd@ca.test', 'reader'); ed, edid = invite('ed@ca.test', 'editor'); out, outid = invite('out@ca.test', 'outsider')
st, d = o.post('spaces/create', {'name': 'Card Test', 'slug': 'cardtest'}); sid = d['data']['id']
st, d = o.post('spaces/members/add', {'spaceId': sid, 'role': 'reader', 'userIds': [rdid], 'groupIds': []}); ok('Leser im Bereich', st == 200)
st, d = o.post('spaces/members/add', {'spaceId': sid, 'role': 'writer', 'userIds': [edid], 'groupIds': []}); ok('Bearbeiter im Bereich', st == 200)


st, d = o.post('bases/create', {'spaceId': sid, 'title': 'Karten', 'template': 'kanban'}); ok('Kanban-Base angelegt', st == 200); pid = d['data']['id']
st, d = o.post('bases/info', {'pageId': pid}); info = d['data']; name_id = next(p['id'] for p in info['properties'] if p['isPrimary'])
ok('Besitzer darf kommentieren (canComment)', info['permissions']['canComment'] is True)
st, d = rd.post('bases/info', {'pageId': pid}); ok('Leser: nicht bearbeiten, nicht kommentieren (Standard)', d['data']['permissions'] == {'canEdit': False, 'canComment': False}, str(d['data']['permissions']))
st, d = ed.post('bases/info', {'pageId': pid}); ok('Bearbeiter darf kommentieren', d['data']['permissions']['canComment'] is True)
st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': {name_id: 'Karte 1'}}); r1 = d['data']['id']
st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': {name_id: 'Karte 2'}}); r2 = d['data']['id']
ZERO = '00000000-0000-4000-8000-000000000000'

# ---------------------------------------------------------------- Kommentare (1.1.4)
C = 'bases/cards/comments'
st, d = o.post(C + '/create', {'pageId': pid, 'rowId': r1, 'content': 'Erster\u0000 Kommentar\u202e'}); ok('Kommentar anlegen (Steuerzeichen entfernt)', st == 200 and d['data']['content'] == 'Erster Kommentar', str(d)[:200]); c1 = d['data']['id']
ok('Autor wird mitgegeben', d['data']['author']['name'] == 'admin' or d['data']['author']['id'] == q("select id from users where email='admin@example.org'"), str(d['data']['author']))
for name, body in [('leer', {'content': ''}), ('nur Leerraum', {'content': ' \u0000 '}), ('zu lang', {'content': 'x' * 4001}), ('keine Zeile', {'rowId': 'abc', 'content': 'x'}), ('Zahl', {'content': 5})]:
    st, d = o.post(C + '/create', {'pageId': pid, 'rowId': r1, **body}); ok(f'Abgelehnt (400): {name}', st == 400, str((st, d))[:120])
st, d = o.post(C + '/create', {'pageId': pid, 'rowId': ZERO, 'content': 'x'}); ok('Unbekannte Karte (404)', st == 404)
st, d = o.post(C + '/create', {'pageId': pid, 'rowId': r1, 'content': 'x' * 4000}); ok('Kommentar an der Obergrenze erlaubt', st == 200)
st, d = o.post(C + '/create', {'pageId': pid, 'rowId': r1, 'content': '<script>alert(1)</script> **fett**'}); ok('HTML/Markdown bleibt Text (unveraendert gespeichert)', d['data']['content'] == '<script>alert(1)</script> **fett**')

# Rechte
st, d = rd.post(C + '/create', {'pageId': pid, 'rowId': r1, 'content': 'Leser'}); ok('Leser darf nicht kommentieren (403)', st == 403, str((st, d))[:100])
st, d = rd.post(C, {'pageId': pid, 'rowId': r1}); ok('Leser darf lesen', st == 200 and len(d['data']['items']) == 3, str(d)[:120])
st, d = out.post(C, {'pageId': pid, 'rowId': r1}); ok('Fremde duerfen nicht lesen (403/404)', st in (403, 404), str(st))
st, d = out.post(C + '/create', {'pageId': pid, 'rowId': r1, 'content': 'x'}); ok('Fremde duerfen nicht kommentieren (403/404)', st in (403, 404))
st, d = S().post(C, {'pageId': pid, 'rowId': r1}); ok('Ohne Anmeldung (401)', st == 401)
q(f"update spaces set settings = jsonb_set(coalesce(settings, jsonb_build_object()), '{{comments}}', jsonb_build_object('allowViewerComments', true)) where id='{sid}'")
st, d = rd.post('bases/info', {'pageId': pid}); ok('Mit "Leser duerfen kommentieren" im Bereich: Leser darf (canComment)', d['data']['permissions'] == {'canEdit': False, 'canComment': True}, str(d['data']['permissions']))
st, d = rd.post(C + '/create', {'pageId': pid, 'rowId': r2, 'content': 'Von Leser'}); ok('Leser kommentiert, wenn erlaubt', st == 200, str((st, d))[:100]); rc = d['data']['id']
st, d = rd.post(C + '/update', {'pageId': pid, 'commentId': rc, 'content': 'Von Leser, geaendert'}); ok('Eigenen Kommentar aendern', st == 200 and d['data']['content'] == 'Von Leser, geaendert' and d['data']['updatedAt'] >= d['data']['createdAt'])
st, d = rd.post(C + '/update', {'pageId': pid, 'commentId': c1, 'content': 'gekapert'}); ok('Fremden Kommentar aendern verboten (403)', st == 403)
st, d = ed.post(C + '/update', {'pageId': pid, 'commentId': rc, 'content': 'gekapert'}); ok('Auch Bearbeiter aendern fremde Kommentare nicht (403)', st == 403)
st, d = rd.post(C + '/delete', {'pageId': pid, 'commentId': c1}); ok('Leser loescht fremden Kommentar nicht (403)', st == 403)
st, d = ed.post(C + '/delete', {'pageId': pid, 'commentId': rc}); ok('Bearbeiter darf fremden Kommentar entfernen (Moderation)', st == 200)
st, d = rd.post(C + '/create', {'pageId': pid, 'rowId': r2, 'content': 'Noch einer'}); rc2 = d['data']['id']
st, d = rd.post(C + '/delete', {'pageId': pid, 'commentId': rc2}); ok('Eigenen Kommentar loeschen', st == 200)
st, d = rd.post(C + '/delete', {'pageId': pid, 'commentId': rc2}); ok('Geloeschter Kommentar nicht mehr da (404)', st == 404)
q(f"update spaces set settings = settings - 'comments' where id='{sid}'")
st, d = rd.post(C + '/update', {'pageId': pid, 'commentId': c1, 'content': 'x'}); ok('Kommentar-ID aus anderer Datenbank (404/403)', st in (403, 404))
st, d = o.post('bases/create', {'spaceId': sid, 'title': 'Andere', 'template': 'kanban'}); other = d['data']['id']
st, d = o.post(C + '/update', {'pageId': other, 'commentId': c1, 'content': 'x'}); ok('Kommentar ueber falsche Datenbank nicht erreichbar (404)', st == 404)

# Uebersicht
st, d = o.post('bases/cards/summary', {'pageId': pid}); items = d['data']['items']
ok('Uebersicht zaehlt Kommentare je Karte', items.get(r1, {}).get('comments') == 3 and r2 not in items, str(items))
st, d = rd.post('bases/cards/summary', {'pageId': pid}); ok('Leser sieht die Uebersicht', st == 200)
st, d = out.post('bases/cards/summary', {'pageId': pid}); ok('Fremde nicht (403/404)', st in (403, 404))

# API-Schluessel: lesen ja, schreiben nein
exp = time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(time.time() + 3600))
st, d = o.post('api-keys/create', {'name': 'cd-read', 'access': 'read', 'expiresAt': exp}); rkey = d['data']['token']; rkid = d['data']['apiKey']['id']
k = S(rkey)
st, d = k.post(C, {'pageId': pid, 'rowId': r1}); ok('Lesender API-Schluessel darf Kommentare lesen', st == 200)
st, d = k.post('bases/cards/summary', {'pageId': pid}); ok('... und die Uebersicht', st == 200)
for p, b in [(C + '/create', {'pageId': pid, 'rowId': r1, 'content': 'x'}), (C + '/update', {'pageId': pid, 'commentId': c1, 'content': 'x'}), (C + '/delete', {'pageId': pid, 'commentId': c1})]:
    st, d = k.post(p, b); ok(f'API-Schluessel darf nicht schreiben: {p}', st in (401, 403), str(st))
o.post('api-keys/revoke', {'apiKeyId': rkid})

# Audit ohne Text
rows = q("select metadata::text from audit where event in ('base.comment_created','base.comment_deleted')")
ok('Audit: Kommentare protokolliert, ohne Text', len(rows.splitlines()) >= 5 and 'Kommentar' not in rows and 'script' not in rows and 'Leser' not in rows, rows[:300])

# Aufraeumen: Zeile loeschen nimmt Kommentare mit
ok('Vor dem Loeschen: Kommentare vorhanden', int(q(f"select count(*) from libredoc_base_row_comments where row_id='{r1}'")) == 3)
st, d = o.post('bases/rows/delete', {'pageId': pid, 'rowIds': [r1]}); ok('Zeile loeschen', st == 200)
ok('Kommentare der Zeile sind mit weg', int(q(f"select count(*) from libredoc_base_row_comments where row_id='{r1}'")) == 0)
st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': {name_id: 'Karte 3'}}); r3 = d['data']['id']
o.post(C + '/create', {'pageId': pid, 'rowId': r3, 'content': 'bleibt nicht'})


# ---------------------------------------------------------------- Spalten (Optionen) einzeln aendern (1.1.12)
OP = 'bases/properties/options'
st, d = o.post('bases/info', {'pageId': pid}); stat = next(p for p in d['data']['properties'] if p['name'] == 'Status'); sid_ = stat['id']; names = lambda pr: [x['name'] for x in pr['typeOptions']['options']]
n0 = names(stat)
st, d = o.post(OP, {'pageId': pid, 'propertyId': sid_, 'op': 'add', 'name': '  Pau\u0000siert '}); ok('Spalte hinzufuegen (bereinigt)', st == 200 and names(d['data']) == n0 + ['Pausiert'], str(d)[:200])
ok('Auswahl kennt keine Stufen', 'category' not in d['data']['typeOptions']['options'][-1])
new_id = d['data']['typeOptions']['options'][-1]['id']
st, d = o.post(OP, {'pageId': pid, 'propertyId': sid_, 'op': 'rename', 'optionId': new_id, 'name': 'Wartet'}); ok('Umbenennen', st == 200 and names(d['data'])[-1] == 'Wartet')
st, d = o.post(OP, {'pageId': pid, 'propertyId': sid_, 'op': 'move', 'optionId': new_id, 'direction': -1}); ok('Nach links', st == 200 and names(d['data'])[-2] == 'Wartet')
st, d = o.post(OP, {'pageId': pid, 'propertyId': sid_, 'op': 'move', 'optionId': new_id, 'direction': 2}); ok('Ungueltige Richtung (400)', st == 400)
st, d = o.post(OP, {'pageId': pid, 'propertyId': sid_, 'op': 'add', 'name': '  '}); ok('Leerer Name (400)', st == 400)
st, d = o.post(OP, {'pageId': pid, 'propertyId': sid_, 'op': 'bogus'}); ok('Unbekannte Aenderung (400)', st == 400)
st, d = o.post(OP, {'pageId': pid, 'propertyId': sid_, 'op': 'rename', 'optionId': 'gibtesnicht', 'name': 'x'}); ok('Unbekannte Spalte (404)', st == 404)
st, d = o.post(OP, {'pageId': pid, 'propertyId': name_id, 'op': 'add', 'name': 'x'}); ok('Textfeld hat keine Spalten (400)', st == 400)
st, d = o.post(OP, {'pageId': pid, 'propertyId': 'p_gibtesnicht', 'op': 'add', 'name': 'x'}); ok('Unbekannte Eigenschaft (404)', st == 404)
st, d = o.post(OP, {'pageId': other, 'propertyId': sid_, 'op': 'add', 'name': 'x'}); ok('Eigenschaft ueber falsche Datenbank (404)', st == 404)
for who, label in [(rd, 'Leser'), (out, 'Fremde')]:
    st, d = who.post(OP, {'pageId': pid, 'propertyId': sid_, 'op': 'add', 'name': 'x'}); ok(f'{label} duerfen Spalten nicht aendern', st in (403, 404), str(st))
st, d = S().post(OP, {'pageId': pid, 'propertyId': sid_, 'op': 'add', 'name': 'x'}); ok('Ohne Anmeldung (401)', st == 401)
st, d = o.post('api-keys/create', {'name': 'cd-w', 'access': 'write', 'expiresAt': exp}); wkey = d['data']['token']; wkid = d['data']['apiKey']['id']
st, d = S(wkey).post(OP, {'pageId': pid, 'propertyId': sid_, 'op': 'add', 'name': 'x'}); ok('API-Schluessel darf Spalten nicht aendern', st in (401, 403), str(st)); o.post('api-keys/revoke', {'apiKeyId': wkid})
# gleichzeitig: jede Person legt eine andere Spalte an, keine geht verloren
import concurrent.futures
def addcol(i): return o.post(OP, {'pageId': pid, 'propertyId': sid_, 'op': 'add', 'name': f'Par{i}'})[0]
with concurrent.futures.ThreadPoolExecutor(8) as ex: codes = list(ex.map(addcol, range(12)))
st, d = o.post('bases/info', {'pageId': pid}); cur = names(next(p for p in d['data']['properties'] if p['id'] == sid_))
ok('12 gleichzeitig angelegte Spalten bleiben alle erhalten', all(c == 200 for c in codes) and all(f'Par{i}' in cur for i in range(12)), str((codes, cur)))
# Entfernen raeumt die Karten aus
stat_cur = next(p for p in d['data']['properties'] if p['id'] == sid_); opt_ids = {x['name']: x['id'] for x in stat_cur['typeOptions']['options']}
st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': {name_id: 'Karte in Wartet', sid_: opt_ids['Wartet']}}); rw = d['data']['id']
st, d = o.post(OP, {'pageId': pid, 'propertyId': sid_, 'op': 'remove', 'optionId': opt_ids['Wartet']}); ok('Spalte entfernen', st == 200 and 'Wartet' not in names(d['data']))
st, d = o.post('bases/rows', {'pageId': pid}); card = next(r for r in d['data']['items'] if r['id'] == rw); ok('Karte der entfernten Spalte hat keinen Status mehr (bleibt erhalten)', sid_ not in card['cells'], str(card['cells']))
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': rw, 'cells': {sid_: opt_ids['Wartet']}}); ok('Entfernte Spalte ist nicht mehr waehlbar', sid_ not in d['data']['cells'], str(d)[:150])

# ---------------------------------------------------------------- Checklisten (1.1.5)
L = 'bases/cards/checklists'
st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': {name_id: 'Karte CL'}}); rc_ = d['data']['id']
st, d = o.post(L + '/create', {'pageId': pid, 'rowId': rc_, 'title': '  Vor der \u202eReise '}); ok('Checkliste anlegen (Titel bereinigt)', st == 200 and d['data']['title'] == 'Vor der Reise' and d['data']['items'] == [], str(d)[:160]); l1 = d['data']['id']
st, d = o.post(L + '/create', {'pageId': pid, 'rowId': rc_}); ok('Ohne Titel: Standardtitel', st == 200 and d['data']['title'] == 'Checklist'); l2 = d['data']['id']
st, d = o.post(L + '/create', {'pageId': pid, 'rowId': rc_, 'title': 'x' * 201}); ok('Zu langer Titel (400)', st == 400)
st, d = o.post(L + '/create', {'pageId': pid, 'rowId': ZERO}); ok('Unbekannte Karte (404)', st == 404)
st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l1, 'addItem': {'text': ' Koffer\u0000  packen '}}); ok('Punkt hinzufuegen (bereinigt)', st == 200 and [i['text'] for i in d['data']['items']] == ['Koffer packen'], str(d)[:200]); it1 = d['data']['items'][0]['id']
st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l1, 'addItem': {'text': 'Ticket <b>buchen</b>'}}); it2 = d['data']['items'][1]['id']; ok('Text bleibt Text', d['data']['items'][1]['text'] == 'Ticket <b>buchen</b>')
st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l1, 'updateItem': {'id': it1, 'done': True}}); ok('Abhaken', st == 200 and d['data']['items'][0]['done'] is True and d['data']['items'][1]['done'] is False)
st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l1, 'updateItem': {'id': it2, 'text': 'Ticket drucken'}}); ok('Punkt umbenennen', d['data']['items'][1]['text'] == 'Ticket drucken')
st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l1, 'updateItem': {'id': it2, 'done': 'ja'}}); ok('Haken nur mit echtem Wahrheitswert (400)', st == 400)
st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l1, 'updateItem': {'id': 'gibtesnicht', 'done': True}}); ok('Unbekannter Punkt (400)', st == 400, str((st, d))[:120])
st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l1, 'addItem': {'text': '  '}}); ok('Leerer Punkt (400)', st == 400)
st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l1, 'title': 'Reise 2027'}); ok('Titel aendern', st == 200 and d['data']['title'] == 'Reise 2027' and len(d['data']['items']) == 2)
for i in range(98):
    st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l2, 'addItem': {'text': f'P{i}'}})
ok('Bis zu 100 Punkte pro Checkliste', st == 200 and len(d['data']['items']) == 98)
o.post(L + '/update', {'pageId': pid, 'checklistId': l2, 'addItem': {'text': 'P98'}}); st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l2, 'addItem': {'text': 'P99'}}); ok('100. Punkt geht', st == 200 and len(d['data']['items']) == 100)
st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l2, 'addItem': {'text': 'zu viel'}}); ok('101. Punkt abgelehnt (400)', st == 400)
st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l2, 'deleteItemId': d and None or 'x'}); ok('Punkt entfernen: unbekannt (400)', st == 400)
st, d = o.post(L, {'pageId': pid, 'rowId': rc_}); ok('Liste der Checklisten', st == 200 and [c['id'] for c in d['data']['items']] == [l1, l2], str(d)[:120])
# gleichzeitige Haken ueberschreiben sich nicht
import concurrent.futures
st, d = o.post(L + '/create', {'pageId': pid, 'rowId': rc_, 'title': 'Parallel'}); l3 = d['data']['id']
def add(i): return S_.post(L + '/update', {'pageId': pid, 'checklistId': l3, 'addItem': {'text': f'Z{i}'}})[0]
S_ = o
with concurrent.futures.ThreadPoolExecutor(8) as ex: codes = list(ex.map(add, range(16)))
st, d = o.post(L, {'pageId': pid, 'rowId': rc_}); par = next(c for c in d['data']['items'] if c['id'] == l3)
ok('16 gleichzeitige Aenderungen gehen alle durch (Zeilensperre)', all(c == 200 for c in codes) and len(par['items']) == 16, str((codes, len(par['items']))))
# Rechte
st, d = rd.post(L, {'pageId': pid, 'rowId': rc_}); ok('Leser darf Checklisten lesen', st == 200 and len(d['data']['items']) == 3)
for p, b in [(L + '/create', {'pageId': pid, 'rowId': rc_}), (L + '/update', {'pageId': pid, 'checklistId': l1, 'updateItem': {'id': it1, 'done': False}}), (L + '/delete', {'pageId': pid, 'checklistId': l1})]:
    st, d = rd.post(p, b); ok(f'Leser darf nicht aendern: {p}', st == 403, str((st, d))[:100])
    st, d = out.post(p, b); ok(f'Fremde: {p}', st in (403, 404), str(st))
st, d = out.post(L, {'pageId': pid, 'rowId': rc_}); ok('Fremde duerfen nicht lesen', st in (403, 404))
st, d = ed.post(L + '/update', {'pageId': pid, 'checklistId': l1, 'updateItem': {'id': it1, 'done': False}}); ok('Bearbeiter darf aendern', st == 200)
st, d = o.post(L + '/update', {'pageId': other, 'checklistId': l1, 'title': 'x'}); ok('Checkliste ueber falsche Datenbank nicht erreichbar (404)', st == 404)
st, d = S().post(L, {'pageId': pid, 'rowId': rc_}); ok('Ohne Anmeldung (401)', st == 401)
# Uebersicht
st, d = o.post('bases/cards/summary', {'pageId': pid}); sm = d['data']['items'][rc_]
ok('Uebersicht: erledigt/gesamt ueber alle Checklisten', sm['checklistTotal'] == 2 + 100 + 16 and sm['checklistDone'] == 0 and sm['comments'] == 0, str(sm))
st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l1, 'updateItem': {'id': it1, 'done': True}}); st, d = o.post('bases/cards/summary', {'pageId': pid}); ok('Uebersicht zaehlt Haken', d['data']['items'][rc_]['checklistDone'] == 1)
# API-Schluessel
st, d = o.post('api-keys/create', {'name': 'cd-read2', 'access': 'read', 'expiresAt': exp}); rkey = d['data']['token']; rkid = d['data']['apiKey']['id']
k = S(rkey); st, d = k.post(L, {'pageId': pid, 'rowId': rc_}); ok('Lesender API-Schluessel darf Checklisten lesen', st == 200)
for p, b in [(L + '/create', {'pageId': pid, 'rowId': rc_}), (L + '/update', {'pageId': pid, 'checklistId': l1, 'title': 'x'}), (L + '/delete', {'pageId': pid, 'checklistId': l1})]:
    st, d = k.post(p, b); ok(f'API-Schluessel darf nicht schreiben: {p}', st in (401, 403), str(st))
o.post('api-keys/revoke', {'apiKeyId': rkid})
# Loeschen
st, d = o.post(L + '/delete', {'pageId': pid, 'checklistId': l2}); ok('Checkliste loeschen', st == 200)
st, d = o.post(L + '/delete', {'pageId': pid, 'checklistId': l2}); ok('Nochmal: 404', st == 404)
ok('Vor dem Loeschen der Karte: Checklisten da', int(q(f"select count(*) from libredoc_base_row_checklists where row_id='{rc_}'")) == 2)
st, d = o.post('bases/rows/delete', {'pageId': pid, 'rowIds': [rc_]}); ok('Karte loeschen', st == 200)
ok('Checklisten der Karte sind mit weg', int(q(f"select count(*) from libredoc_base_row_checklists where row_id='{rc_}'")) == 0)


# ---------------------------------------------------------------- Anhaenge (1.1.7)
import uuid, urllib.parse
F = 'bases/cards/files'
def upload(c, page_id, row_id, name, data, mime='text/plain', fields_first=True, timeout=120):
    b = uuid.uuid4().hex
    def part(n, v): return (f'--{b}\r\nContent-Disposition: form-data; name="{n}"\r\n\r\n{v}\r\n').encode()
    filepart = (f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: {mime}\r\n\r\n').encode() + data + b'\r\n'
    body = (part('pageId', page_id) + part('rowId', row_id) + filepart if fields_first else filepart + part('pageId', page_id) + part('rowId', row_id)) + f'--{b}--\r\n'.encode()
    h = {'content-type': f'multipart/form-data; boundary={b}'}
    if c.key: h['authorization'] = 'Bearer ' + c.key
    r = urllib.request.Request(B + F + '/upload', data=body, headers=h)
    try: x = c.o.open(r, timeout=timeout)
    except urllib.error.HTTPError as e: x = e
    raw = x.read(); code = getattr(x, 'status', None) or x.code
    try: return code, json.loads(raw or b'null')
    except Exception: return code, raw
def download(c, url):
    r = urllib.request.Request(B.replace('/api/', '') + url, headers={'authorization': 'Bearer ' + c.key} if c.key else {})
    try: x = c.o.open(r, timeout=60)
    except urllib.error.HTTPError as e: x = e
    return (getattr(x, 'status', None) or x.code), dict(x.headers), x.read()
def on_disk(path): return subprocess.run(DC + f'libredoc test -e "/app/data/storage/{path}"', shell=True).returncode == 0

st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': {name_id: 'Karte Dateien'}}); rf = d['data']['id']
st, d = upload(o, pid, rf, 'Plan.txt', b'Hallo Anhang'); ok('Datei hochladen', st == 200 and d['data']['fileName'] == 'Plan.txt' and d['data']['fileSize'] == 12, str((st, d))[:200]); fa = d['data']; furl = fa['url']
ok('Adresse zeigt auf die Auslieferung des Kerns', furl == f"/api/files/{fa['id']}/Plan.txt", furl)
st, h, body = download(o, furl); ok('Besitzer kann herunterladen', st == 200 and body == b'Hallo Anhang', str(st))
st, h, body = download(rd, furl); ok('Leser kann herunterladen (Seitenrecht)', st == 200 and body == b'Hallo Anhang', str(st))
st, h, body = download(out, furl); ok('Fremde koennen nicht herunterladen (403/404)', st in (403, 404), str(st))
st, h, body = download(S(), furl); ok('Ohne Anmeldung nicht (401)', st == 401, str(st))
st, d = o.post(F, {'pageId': pid, 'rowId': rf}); ok('Liste der Dateien', st == 200 and [x['id'] for x in d['data']['items']] == [fa['id']] and d['data']['items'][0]['creator']['name'], str(d)[:200])
ok('Datei liegt im Speicher', on_disk(q(f"select file_path from attachments where id='{fa['id']}'")))
ok('Datei gehoert zur Seite der Datenbank', q(f"select page_id from attachments where id='{fa['id']}'") == pid)
st, d = upload(o, pid, rf, 'Seite.html', b'<script>alert(1)</script>', 'text/html'); ok('HTML-Datei hochladen', st == 200, str(d)[:120]); fh = d['data']
st, h, body = download(o, fh['url']); ok('HTML wird als Download ausgeliefert, nicht angezeigt', 'attachment' in h.get('content-disposition', ''), str(h))
ok('Auslieferung mit CSP', 'default-src' in h.get('content-security-policy', ''))
st, d = upload(o, pid, rf, '../../evil\\name?.txt', b'x'); ok('Gefaehrlicher Dateiname wird bereinigt', st == 200 and '/' not in d['data']['fileName'] and '\\' not in d['data']['fileName'] and '..' not in d['data']['fileName'].replace('...', ''), str(d)[:200]); fe = d['data']
# Rechte und Eingaben
st, d = upload(rd, pid, rf, 'Leser.txt', b'x'); ok('Leser darf nicht hochladen (403)', st == 403, str((st, d))[:100])
st, d = upload(out, pid, rf, 'Fremd.txt', b'x'); ok('Fremde duerfen nicht hochladen (403/404)', st in (403, 404), str(st))
st, d = upload(S(), pid, rf, 'Anonym.txt', b'x'); ok('Ohne Anmeldung nicht hochladen (401)', st == 401, str(st))
st, d = upload(o, pid, ZERO, 'x.txt', b'x'); ok('Unbekannte Karte (404)', st == 404, str((st, d))[:100])
st, d = upload(o, 'abc', rf, 'x.txt', b'x'); ok('Ungueltige Seiten-ID (400)', st == 400)
st, d = upload(o, '', rf, 'x.txt', b'x'); ok('Fehlende Seiten-ID (400)', st == 400, str((st, d))[:100])
st, d = upload(o, other, rf, 'x.txt', b'x'); ok('Karte einer anderen Datenbank (404)', st == 404, str((st, d))[:100])
before = int(q("select count(*) from attachments"))
st, d = upload(o, pid, rf, 'Gross.bin', b'\0' * (51 * 1024 * 1024), 'application/octet-stream'); ok('Zu grosse Datei (ueber 50 MB) abgelehnt (413)', st == 413, str((st, d))[:100])
ok('Zu grosse Datei hinterlaesst nichts', int(q("select count(*) from attachments")) == before)
st, d = rd.post(F, {'pageId': pid, 'rowId': rf}); ok('Leser darf die Liste lesen', st == 200 and len(d['data']['items']) == 3)
st, d = out.post(F, {'pageId': pid, 'rowId': rf}); ok('Fremde duerfen die Liste nicht lesen', st in (403, 404))
# Loeschen
st, d = rd.post(F + '/delete', {'pageId': pid, 'attachmentId': fa['id']}); ok('Leser darf nicht loeschen (403)', st == 403, str((st, d))[:100])
st, d = out.post(F + '/delete', {'pageId': pid, 'attachmentId': fa['id']}); ok('Fremde duerfen nicht loeschen (403/404)', st in (403, 404))
st, d = o.post(F + '/delete', {'pageId': other, 'attachmentId': fa['id']}); ok('Datei ueber falsche Datenbank nicht erreichbar (404)', st == 404)
st, d = upload(ed, pid, rf, 'Von-Bearbeiter.txt', b'ed'); ok('Bearbeiter darf hochladen', st == 200); fed = d['data']
path_ed = q(f"select file_path from attachments where id='{fed['id']}'")
st, d = ed.post(F + '/delete', {'pageId': pid, 'attachmentId': fed['id']}); ok('Eigene Datei loeschen', st == 200)
ok('Datei ist aus Speicher und Datenbank weg', not on_disk(path_ed) and int(q(f"select count(*) from attachments where id='{fed['id']}'")) == 0)
st, d = ed.post(F + '/delete', {'pageId': pid, 'attachmentId': fed['id']}); ok('Nochmal: 404', st == 404)
st, d = upload(ed, pid, rf, 'Zweite.txt', b'ed2'); f2 = d['data']
st, d = o.post(F + '/delete', {'pageId': pid, 'attachmentId': f2['id']}); ok('Besitzer (Bearbeitungsrecht) darf fremde Datei loeschen', st == 200)
# Uebersicht, API-Schluessel
st, d = o.post('bases/cards/summary', {'pageId': pid}); ok('Uebersicht zaehlt Dateien', d['data']['items'][rf]['files'] == 3, str(d['data']['items'].get(rf)))
st, d = o.post('api-keys/create', {'name': 'cd-read3', 'access': 'read', 'expiresAt': exp}); rkey = d['data']['token']; rkid = d['data']['apiKey']['id']
k = S(rkey); st, d = k.post(F, {'pageId': pid, 'rowId': rf}); ok('Lesender API-Schluessel darf die Dateiliste lesen', st == 200)
st, d = upload(k, pid, rf, 'Key.txt', b'x'); ok('API-Schluessel darf nicht hochladen', st in (401, 403), str(st))
st, d = k.post(F + '/delete', {'pageId': pid, 'attachmentId': fa['id']}); ok('API-Schluessel darf nicht loeschen', st in (401, 403), str(st))
o.post('api-keys/revoke', {'apiKeyId': rkid})
# Audit ohne Dateinamen
rows = q("select metadata::text from audit where event in ('base.file_added','base.file_removed')")
ok('Audit: Dateien protokolliert, ohne Namen', len(rows.splitlines()) >= 5 and 'Plan' not in rows and 'html' not in rows.lower().replace('.html', 'x') and 'Bearbeiter' not in rows, rows[:300])
# Obergrenze pro Karte
time.sleep(61)  # Drosselung der Uploads (60 pro Minute) zuruecksetzen
st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': {name_id: 'Karte Menge'}}); rm = d['data']['id']
for i in range(50): st, d = upload(o, pid, rm, f'f{i}.txt', b'x')
ok('50 Dateien pro Karte', st == 200 and int(q(f"select count(*) from libredoc_base_row_attachments where row_id='{rm}'")) == 50)
st, d = upload(o, pid, rm, 'f51.txt', b'x'); ok('51. Datei abgelehnt (400)', st == 400, str((st, d))[:100])
# Zeile loeschen raeumt Dateien auf
paths = [p for p in q(f"select a.file_path from attachments a join libredoc_base_row_attachments l on l.attachment_id=a.id where l.row_id in ('{rf}','{rm}')").splitlines()]
ok('Vor dem Loeschen: Dateien im Speicher', len(paths) == 53 and all(on_disk(p) for p in paths[:3]), str(len(paths)))
st, d = o.post('bases/rows/delete', {'pageId': pid, 'rowIds': [rf, rm]}); ok('Karten mit Dateien loeschen', st == 200)
time.sleep(2)  # Speicher wird im Hintergrund aufgeraeumt
ok('Dateien sind aus der Datenbank weg', int(q(f"select count(*) from attachments where file_path in ({','.join(repr(p) for p in paths)})")) == 0)
ok('Dateien sind aus dem Speicher weg', not any(on_disk(p) for p in paths))
ok('Zuordnungen sind weg', int(q(f"select count(*) from libredoc_base_row_attachments where row_id in ('{rf}','{rm}')")) == 0)

# Drosselung: Kommentare anlegen (120 pro Minute und Person), Aendern und Lesen bleiben frei
time.sleep(61)
st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': {name_id: 'Karte Flut'}}); rfl = d['data']['id']
codes = [o.post(C + '/create', {'pageId': pid, 'rowId': rfl, 'content': f'k{i}'})[0] for i in range(130)]
ok('Kommentare anlegen wird gedrosselt (429 nach 120)', codes[:120] == [200] * 120 and 429 in codes[120:], str(codes[115:]))
st, d = o.post(C, {'pageId': pid, 'rowId': rfl}); ok('Lesen bleibt frei', st == 200 and len(d['data']['items']) == 120, str(st))
st, d = o.post(C + '/update', {'pageId': pid, 'commentId': d['data']['items'][0]['id'], 'content': 'geaendert'}); ok('Aendern bleibt frei', st == 200, str(st))

print('ALLES OK')
q("delete from spaces where slug='cardtest'"); q("delete from users where email in ('rd@ca.test','ed@ca.test','out@ca.test')")
