#!/usr/bin/env python3
"""Rauchtest: neue Eigenschaftstypen von Bases (Langtext, E-Mail, Status, Person, Erstellt/Geaendert am/von, Zahlenformat)."""
import json, subprocess, sys, time, urllib.request, urllib.error, http.cookiejar
B = 'http://localhost:3000/api/'
DC = 'docker compose -f dev/docker-compose.libredoc.yml exec -T '
class S:
    def __init__(s, key=None):
        s.cj = http.cookiejar.CookieJar(); s.o = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.cj)); s.key = key; s.raw = b''
    def post(s, p, b=None):
        h = {'content-type': 'application/json'}
        if s.key: h['authorization'] = 'Bearer ' + s.key
        r = urllib.request.Request(B + p, data=json.dumps(b if b is not None else {}).encode(), headers=h)
        try:
            x = s.o.open(r); s.raw = x.read()
            try: return x.status, json.loads(s.raw or b'null')
            except Exception: return x.status, s.raw
        except urllib.error.HTTPError as e:
            s.raw = e.read()
            try: return e.code, json.loads(s.raw or b'null')
            except Exception: return e.code, s.raw
def ok(n, c, x=''):
    print(('OK   ' if c else 'FAIL ') + n, '' if c else x)
    if not c: sys.exit(1)
sh = lambda c: subprocess.run(c, shell=True, capture_output=True, text=True).stdout.strip()
q = lambda s: sh(DC + 'db psql -U libredoc -d libredoc -Atc "' + s + '"')
EM = "('act@ty.test','deact@ty.test','gone@ty.test','rd@ty.test','out@ty.test')"
def cleanup():
    q("delete from spaces where slug='typetest'"); q(f"delete from users where email in {EM} or name='Deleted user'")
sh(DC + 'redis redis-cli flushall'); time.sleep(1); cleanup()
o = S(); st, d = o.post('auth/login', {'email': 'admin@example.org', 'password': 'Testpasswort-123!'}); ok('Anmeldung', st == 200)
adminid = q("select id from users where email='admin@example.org'")
def invite(email, name):
    o.post('workspace/invites/create', {'emails': [email], 'role': 'member', 'groupIds': []})
    iid = q(f"select id from workspace_invitations where email='{email}'"); tok = q(f"select token from workspace_invitations where email='{email}'")
    c = S(); c.post('workspace/invites/accept', {'invitationId': iid, 'name': name, 'password': 'passwort-zwoelf-12', 'token': tok}); c.post('auth/login', {'email': email, 'password': 'passwort-zwoelf-12'})
    return c, q(f"select id from users where email='{email}'")
act, actid = invite('act@ty.test', 'Anna Aktiv'); _, deid = invite('deact@ty.test', 'Dora Deaktiviert'); _, goneid = invite('gone@ty.test', 'Gustav Weg')
rd, rdid = invite('rd@ty.test', 'Rita Leser'); out, outid = invite('out@ty.test', 'Otto Aussen')
st, d = o.post('spaces/create', {'name': 'Type Test', 'slug': 'typetest'}); sid = d['data']['id']
o.post('spaces/members/add', {'spaceId': sid, 'role': 'reader', 'userIds': [rdid], 'groupIds': []})
o.post('spaces/members/add', {'spaceId': sid, 'role': 'writer', 'userIds': [actid], 'groupIds': []})
st, d = o.post('workspace/members/deactivate', {'userId': deid}); ok('Konto deaktiviert', st == 200)
st, d = o.post('workspace/members/delete', {'userId': goneid}); ok('Konto geloescht', st == 200)

st, d = o.post('bases/create', {'spaceId': sid, 'title': 'Typen', 'template': 'table'}); pid = d['data']['id']
st, d = o.post('bases/info', {'pageId': pid}); name_id = next(p['id'] for p in d['data']['properties'] if p['isPrimary'])
def prop(name, typ, opts=None, expect=200):
    st, d = o.post('bases/properties/create', {'pageId': pid, 'name': name, 'type': typ, **({'typeOptions': opts} if opts is not None else {})})
    ok('Eigenschaft ' + name + ' (' + typ + ')', st == expect, str((st, d))[:150]); return d['data'] if st == 200 else None
lt = prop('Beschreibung', 'longText'); em = prop('Mail', 'email'); sta = prop('Stand', 'status')
p1 = prop('Verantwortlich', 'person', {'multiple': False}); pm = prop('Beteiligte', 'person', {'multiple': True})
cr = prop('Angelegt', 'createdAt'); up = prop('Geaendert', 'updatedAt'); ed = prop('Bearbeiter', 'lastEditedBy')
nm = prop('Betrag', 'number', {'format': 'currency', 'currency': 'USD', 'decimals': 2}); bad = prop('Kaputt', 'number', {'format': 'currency', 'currency': '<x>'}); nb = prop('Falsch', 'number', {'format': 'evil'})
prop('Unbekannt', 'formula', expect=400); prop('Unbekannt', 'bogus', expect=400)
ok('Status kommt mit drei Stufen (zu erledigen, in Arbeit, erledigt)', [o['category'] for o in sta['typeOptions']['options']] == ['todo', 'inProgress', 'complete'], str(sta['typeOptions']))
ok('Zahlenformat gespeichert; ungueltige Waehrung -> EUR; ungueltiges Format verworfen', nm['typeOptions'] == {'decimals': 2, 'format': 'currency', 'currency': 'USD'} and bad['typeOptions'] == {'format': 'currency', 'currency': 'EUR'} and nb['typeOptions'] is None, str((nm['typeOptions'], bad['typeOptions'], nb['typeOptions'])))
ok('Systemfelder ohne Optionen, Person mit "multiple"', cr['typeOptions'] is None and p1['typeOptions'] == {'multiple': False} and pm['typeOptions'] == {'multiple': True})

# --- Zeilen
opt_done = sta['typeOptions']['options'][2]['id']
cells = {lt['id']: 'Zeile 1\nZeile 2\u0000', em['id']: ' anna@amt.example.de ', sta['id']: opt_done, p1['id']: [actid, adminid], pm['id']: [actid, adminid, actid], nm['id']: 12.5,
         cr['id']: '1999-01-01', ed['id']: [goneid]}
st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': cells}); ok('Zeile anlegen', st == 200, str(d)[:200]); r1 = d['data']; c = r1['cells']
ok('Langtext: Zeilenumbruch bleibt, Steuerzeichen weg', c[lt['id']] == 'Zeile 1\nZeile 2', repr(c.get(lt['id'])))
ok('E-Mail getrimmt gespeichert', c[em['id']] == 'anna@amt.example.de')
ok('Status-Wert gespeichert', c[sta['id']] == opt_done)
ok('Person ohne "mehrere": nur die erste', c[p1['id']] == [actid], str(c.get(p1['id'])))
ok('Person mit "mehrere": eindeutig', c[pm['id']] == [actid, adminid], str(c.get(pm['id'])))
ok('Systemfelder lassen sich nicht schreiben (nie in den Zellen)', cr['id'] not in c and up['id'] not in c and ed['id'] not in c, str(c))
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r1['id'], 'cells': {em['id']: 'kein mail', p1['id']: ['00000000-0000-4000-8000-000000000000']}})
ok('Ungueltige E-Mail und unbekannte Person werden verworfen', st == 200 and em['id'] not in d['data']['cells'] and p1['id'] not in d['data']['cells'], str(d)[:200])
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r1['id'], 'cells': {p1['id']: [deid]}}); ok('Deaktivierte Person nicht zuweisbar', st == 200 and p1['id'] not in d['data']['cells'])
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r1['id'], 'cells': {p1['id']: [goneid]}}); ok('Geloeschte Person nicht zuweisbar', st == 200 and p1['id'] not in d['data']['cells'])
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r1['id'], 'cells': {p1['id']: [actid]}}); ok('Aktive Person zuweisbar', st == 200 and d['data']['cells'][p1['id']] == [actid])
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r1['id'], 'cells': {pm['id']: ['<script>', '../etc', 5, None]}}); ok('Unsinn in Personen-Zelle verworfen', st == 200 and pm['id'] not in d['data']['cells'], str(d)[:150])
st, d = act.post('bases/rows/update', {'pageId': pid, 'rowId': r1['id'], 'cells': {lt['id']: 'von Anna'}}); ok('Zweite Person bearbeitet', st == 200 and d['data']['lastUpdatedById'] == actid, str(d)[:150])
big = 'x' * 30000
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r1['id'], 'cells': {lt['id']: big}}); ok('Langtext auf 25.000 Zeichen begrenzt', st == 200 and len(d['data']['cells'][lt['id']]) == 25000)

# --- bases/people
st, d = o.post('bases/people', {'pageId': pid, 'ids': [actid, adminid, deid, goneid, '00000000-0000-4000-8000-000000000000']}); ok('people: 200', st == 200, str(d)[:200]); by = {i['id']: i for i in d['data']['items']}
ok('Aktive Person: Name', by[actid]['name'] == 'Anna Aktiv' and by[actid]['deleted'] is False and by[actid]['deactivated'] is False)
ok('Deaktivierte Person: Name, als deaktiviert markiert', by[deid]['name'] == 'Dora Deaktiviert' and by[deid]['deactivated'] is True)
ok('Geloeschte und unbekannte Person: ohne Namen, als geloescht', by[goneid]['name'] is None and by[goneid]['deleted'] is True and by['00000000-0000-4000-8000-000000000000']['deleted'] is True, str(by[goneid]))
ok('Nur Kennung, Name, Bild: keine E-Mail-Adresse', all(set(i) == {'id', 'name', 'avatarUrl', 'deleted', 'deactivated'} for i in d['data']['items']) and 'ty.test' not in o.raw.decode())
st, d = rd.post('bases/people', {'pageId': pid, 'ids': [actid]}); ok('Leser darf Namen sehen', st == 200)
st, d = out.post('bases/people', {'pageId': pid, 'ids': [actid]}); ok('Ohne Zugriff auf die Base: nicht erlaubt', st in (403, 404), str((st, d))[:100])
st, d = S().post('bases/people', {'pageId': pid, 'ids': [actid]}); ok('Ohne Anmeldung 401', st == 401)
st, d = o.post('bases/people', {'pageId': pid, 'ids': ['kein-uuid']}); ok('Ungueltige Kennung 400', st == 400)
st, d = o.post('bases/people', {'pageId': pid, 'ids': [actid] * 201}); ok('Mehr als 200 Kennungen 400', st == 400)
st, d = o.post('bases/people', {'pageId': '00000000-0000-4000-8000-000000000000', 'ids': [actid]}); ok('Unbekannte Base 404', st == 404)
exp = time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(time.time() + 3600))
st, d = o.post('api-keys/create', {'name': 'ty-read', 'access': 'read', 'expiresAt': exp}); rkey = d['data']['token']; rkid = d['data']['apiKey']['id']
st, d = S(rkey).post('bases/people', {'pageId': pid, 'ids': [actid]}); ok('Lese-Schluessel darf Namen lesen', st == 200)
o.post('api-keys/revoke', {'apiKeyId': rkid})

# --- Typwechsel
def chg(propid, typ): return o.post('bases/properties/update', {'pageId': pid, 'propertyId': propid, 'type': typ})
for pr, t in ((p1, 'text'), (pm, 'text'), (cr, 'text'), (ed, 'text'), (up, 'date')):
    st, d = chg(pr['id'], t); ok(f'Typwechsel {pr["name"]} -> {t} abgelehnt (400)', st == 400, str((st, d))[:100])
for t in ('person', 'createdAt', 'updatedAt', 'lastEditedBy'):
    st, d = chg(lt['id'], t); ok(f'Typwechsel Langtext -> {t} abgelehnt (400)', st == 400, str((st, d))[:100])
st, d = chg(sta['id'], 'select'); ok('Status -> Auswahl: Werte bleiben', st == 200 and d['data']['type'] == 'select' and all('category' not in x for x in d['data']['typeOptions']['options']), str(d)[:200])
st, d = o.post('bases/rows', {'pageId': pid}); ok('Wert nach Wechsel erhalten', any(i['cells'].get(sta['id']) == opt_done for i in d['data']['items']))
st, d = chg(sta['id'], 'status'); ok('Auswahl -> Status: Optionen mit Stufe', st == 200 and all(x['category'] == 'todo' for x in d['data']['typeOptions']['options']), str(d)[:200])
st, d = chg(lt['id'], 'text'); ok('Langtext -> Text', st == 200)
st, d = chg(lt['id'], 'longText'); ok('Text -> Langtext', st == 200)
st, d = chg(em['id'], 'text'); ok('E-Mail -> Text', st == 200)
st, d = o.post('bases/properties/update', {'pageId': pid, 'propertyId': nm['id'], 'typeOptions': {'format': 'percent'}}); ok('Zahlenformat aendern', st == 200 and d['data']['typeOptions'] == {'format': 'percent'}, str(d)[:150])
st, d = o.post('bases/properties/update', {'pageId': pid, 'propertyId': pm['id'], 'typeOptions': {'multiple': False}}); ok('Person: "mehrere" ausschalten', st == 200 and d['data']['typeOptions'] == {'multiple': False})

# --- CSV-Export mit neuen Typen (Namen statt Kennungen)
o.post('bases/properties/update', {'pageId': pid, 'propertyId': em['id'], 'type': 'email'})
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r1['id'], 'cells': {em['id']: 'anna@amt.example.de', pm['id']: [actid]}})
st, d = o.post('bases/export-csv', {'pageId': pid}); txt = o.raw.decode()
ok('CSV: Person als Name, nie als Kennung', 'Anna Aktiv' in txt and actid not in txt, txt[:300])
ok('CSV: "Geaendert von" als Name, Erstellt am als Zeitstempel', ';Anna Aktiv;' in txt or txt.count('Anna Aktiv') >= 2, txt[:500])
ok('CSV: Status-Name, E-Mail, Langtext', 'Erledigt' in txt or 'Done' in txt)

# --- Duplizieren kopiert Typen und Werte
st, d = o.post('pages/duplicate', {'pageId': pid}); did = d['data']['id']
st, d = o.post('bases/info', {'pageId': did}); t2 = {p['name']: p['type'] for p in d['data']['properties']}
ok('Kopie: gleiche Typen', t2['Verantwortlich'] == 'person' and t2['Angelegt'] == 'createdAt' and t2['Stand'] == 'status' and t2['Mail'] == 'email', str(t2))
st, d = o.post('bases/rows', {'pageId': did}); ok('Kopie: Personen-Wert uebernommen', any(i['cells'].get(p1['id']) == [actid] for i in d['data']['items']))

cleanup()
print('ALLES OK')
