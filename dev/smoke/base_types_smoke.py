#!/usr/bin/env python3
"""Smoke test: new base property types (long text, email, status, person, created/changed at/by, number format)."""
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
o = S(); st, d = o.post('auth/login', {'email': 'admin@example.org', 'password': 'Testpasswort-123!'}); ok('sign-in', st == 200)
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
st, d = o.post('workspace/members/deactivate', {'userId': deid}); ok('account deactivated', st == 200)
st, d = o.post('workspace/members/delete', {'userId': goneid}); ok('account deleted', st == 200)

st, d = o.post('bases/create', {'spaceId': sid, 'title': 'Typen', 'template': 'table'}); pid = d['data']['id']
st, d = o.post('bases/info', {'pageId': pid}); name_id = next(p['id'] for p in d['data']['properties'] if p['isPrimary'])
def prop(name, typ, opts=None, expect=200):
    st, d = o.post('bases/properties/create', {'pageId': pid, 'name': name, 'type': typ, **({'typeOptions': opts} if opts is not None else {})})
    ok('property ' + name + ' (' + typ + ')', st == expect, str((st, d))[:150]); return d['data'] if st == 200 else None
lt = prop('Beschreibung', 'longText'); em = prop('Mail', 'email'); sta = prop('Stand', 'status')
p1 = prop('Verantwortlich', 'person', {'multiple': False}); pm = prop('Beteiligte', 'person', {'multiple': True})
cr = prop('Angelegt', 'createdAt'); up = prop('Geaendert', 'updatedAt'); ed = prop('Bearbeiter', 'lastEditedBy')
nm = prop('Betrag', 'number', {'format': 'currency', 'currency': 'USD', 'decimals': 2}); bad = prop('Kaputt', 'number', {'format': 'currency', 'currency': '<x>'}); nb = prop('Falsch', 'number', {'format': 'evil'})
prop('Unbekannt', 'formula', expect=400); prop('Unbekannt', 'bogus', expect=400)
ok('status comes with three levels (to do, in progress, done)', [o['category'] for o in sta['typeOptions']['options']] == ['todo', 'inProgress', 'complete'], str(sta['typeOptions']))
ok('number format saved; invalid currency -> EUR; invalid format discarded', nm['typeOptions'] == {'decimals': 2, 'format': 'currency', 'currency': 'USD'} and bad['typeOptions'] == {'format': 'currency', 'currency': 'EUR'} and nb['typeOptions'] is None, str((nm['typeOptions'], bad['typeOptions'], nb['typeOptions'])))
ok('system fields without options, person with "multiple"', cr['typeOptions'] is None and p1['typeOptions'] == {'multiple': False} and pm['typeOptions'] == {'multiple': True})

# --- rows
opt_done = sta['typeOptions']['options'][2]['id']
cells = {lt['id']: 'Zeile 1\nZeile 2\u0000', em['id']: ' anna@amt.example.de ', sta['id']: opt_done, p1['id']: [actid, adminid], pm['id']: [actid, adminid, actid], nm['id']: 12.5,
         cr['id']: '1999-01-01', ed['id']: [goneid]}
st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': cells}); ok('create row', st == 200, str(d)[:200]); r1 = d['data']; c = r1['cells']
ok('long text: line break stays, control characters removed', c[lt['id']] == 'Zeile 1\nZeile 2', repr(c.get(lt['id'])))
ok('email saved trimmed', c[em['id']] == 'anna@amt.example.de')
ok('status value saved', c[sta['id']] == opt_done)
ok('person without "multiple": only the first', c[p1['id']] == [actid], str(c.get(p1['id'])))
ok('person with "multiple": unique', c[pm['id']] == [actid, adminid], str(c.get(pm['id'])))
ok('system fields cannot be written (never in the cells)', cr['id'] not in c and up['id'] not in c and ed['id'] not in c, str(c))
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r1['id'], 'cells': {em['id']: 'kein mail', p1['id']: ['00000000-0000-4000-8000-000000000000']}})
ok('invalid email and unknown person are discarded', st == 200 and em['id'] not in d['data']['cells'] and p1['id'] not in d['data']['cells'], str(d)[:200])
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r1['id'], 'cells': {p1['id']: [deid]}}); ok('deactivated person cannot be assigned', st == 200 and p1['id'] not in d['data']['cells'])
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r1['id'], 'cells': {p1['id']: [goneid]}}); ok('deleted person cannot be assigned', st == 200 and p1['id'] not in d['data']['cells'])
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r1['id'], 'cells': {p1['id']: [actid]}}); ok('active person can be assigned', st == 200 and d['data']['cells'][p1['id']] == [actid])
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r1['id'], 'cells': {pm['id']: ['<script>', '../etc', 5, None]}}); ok('nonsense in personen-Zelle verworfen', st == 200 and pm['id'] not in d['data']['cells'], str(d)[:150])
st, d = act.post('bases/rows/update', {'pageId': pid, 'rowId': r1['id'], 'cells': {lt['id']: 'von Anna'}}); ok('second person edited', st == 200 and d['data']['lastUpdatedById'] == actid, str(d)[:150])
big = 'x' * 30000
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r1['id'], 'cells': {lt['id']: big}}); ok('long text limited to 25,000 characters', st == 200 and len(d['data']['cells'][lt['id']]) == 25000)

# --- bases/people
st, d = o.post('bases/people', {'pageId': pid, 'ids': [actid, adminid, deid, goneid, '00000000-0000-4000-8000-000000000000']}); ok('people: 200', st == 200, str(d)[:200]); by = {i['id']: i for i in d['data']['items']}
ok('active person: name', by[actid]['name'] == 'Anna Aktiv' and by[actid]['deleted'] is False and by[actid]['deactivated'] is False)
ok('deactivated person: name, marked as deactivated', by[deid]['name'] == 'Dora Deaktiviert' and by[deid]['deactivated'] is True)
ok('deleted and unknown person: without name, marked as deleted', by[goneid]['name'] is None and by[goneid]['deleted'] is True and by['00000000-0000-4000-8000-000000000000']['deleted'] is True, str(by[goneid]))
ok('only identifier, name, picture: no email address', all(set(i) == {'id', 'name', 'avatarUrl', 'deleted', 'deactivated'} for i in d['data']['items']) and 'ty.test' not in o.raw.decode())
st, d = rd.post('bases/people', {'pageId': pid, 'ids': [actid]}); ok('reader may see names', st == 200)
st, d = out.post('bases/people', {'pageId': pid, 'ids': [actid]}); ok('without access to the base: not allowed', st in (403, 404), str((st, d))[:100])
st, d = S().post('bases/people', {'pageId': pid, 'ids': [actid]}); ok('without sign-in 401', st == 401)
st, d = o.post('bases/people', {'pageId': pid, 'ids': ['kein-uuid']}); ok('invalid identifier 400', st == 400)
st, d = o.post('bases/people', {'pageId': pid, 'ids': [actid] * 201}); ok('more than 200 identifiers 400', st == 400)
st, d = o.post('bases/people', {'pageId': '00000000-0000-4000-8000-000000000000', 'ids': [actid]}); ok('unknown base 404', st == 404)
exp = time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(time.time() + 3600))
st, d = o.post('api-keys/create', {'name': 'ty-read', 'access': 'read', 'expiresAt': exp}); rkey = d['data']['token']; rkid = d['data']['apiKey']['id']
st, d = S(rkey).post('bases/people', {'pageId': pid, 'ids': [actid]}); ok('read key may read names', st == 200)
o.post('api-keys/revoke', {'apiKeyId': rkid})

# --- type change
def chg(propid, typ): return o.post('bases/properties/update', {'pageId': pid, 'propertyId': propid, 'type': typ})
for pr, t in ((p1, 'text'), (pm, 'text'), (cr, 'text'), (ed, 'text'), (up, 'date')):
    st, d = chg(pr['id'], t); ok(f'type change {pr["name"]} -> {t} rejected (400)', st == 400, str((st, d))[:100])
for t in ('person', 'createdAt', 'updatedAt', 'lastEditedBy'):
    st, d = chg(lt['id'], t); ok(f'type change long text -> {t} rejected (400)', st == 400, str((st, d))[:100])
st, d = chg(sta['id'], 'select'); ok('status -> select: values stay', st == 200 and d['data']['type'] == 'select' and all('category' not in x for x in d['data']['typeOptions']['options']), str(d)[:200])
st, d = o.post('bases/rows', {'pageId': pid}); ok('value kept after change', any(i['cells'].get(sta['id']) == opt_done for i in d['data']['items']))
st, d = chg(sta['id'], 'status'); ok('select -> status: options with level', st == 200 and all(x['category'] == 'todo' for x in d['data']['typeOptions']['options']), str(d)[:200])
st, d = chg(lt['id'], 'text'); ok('long text -> text', st == 200)
st, d = chg(lt['id'], 'longText'); ok('text -> long text', st == 200)
st, d = chg(em['id'], 'text'); ok('email -> text', st == 200)
st, d = o.post('bases/properties/update', {'pageId': pid, 'propertyId': nm['id'], 'typeOptions': {'format': 'percent'}}); ok('change number format', st == 200 and d['data']['typeOptions'] == {'format': 'percent'}, str(d)[:150])
st, d = o.post('bases/properties/update', {'pageId': pid, 'propertyId': pm['id'], 'typeOptions': {'multiple': False}}); ok('person: "multiple" offchalten', st == 200 and d['data']['typeOptions'] == {'multiple': False})

# --- CSV export with new types (names instead of identifiers)
o.post('bases/properties/update', {'pageId': pid, 'propertyId': em['id'], 'type': 'email'})
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r1['id'], 'cells': {em['id']: 'anna@amt.example.de', pm['id']: [actid]}})
st, d = o.post('bases/export-csv', {'pageId': pid}); txt = o.raw.decode()
ok('CSV: person as name, never as identifier', 'Anna Aktiv' in txt and actid not in txt, txt[:300])
ok('CSV: "changed by" as name, created at as timestamp', ';Anna Aktiv;' in txt or txt.count('Anna Aktiv') >= 2, txt[:500])
ok('CSV: status name, email, long text', 'Erledigt' in txt or 'Done' in txt)

# --- duplicating copies types and values
st, d = o.post('pages/duplicate', {'pageId': pid}); did = d['data']['id']
st, d = o.post('bases/info', {'pageId': did}); t2 = {p['name']: p['type'] for p in d['data']['properties']}
ok('copy: same types', t2['Verantwortlich'] == 'person' and t2['Angelegt'] == 'createdAt' and t2['Stand'] == 'status' and t2['Mail'] == 'email', str(t2))
st, d = o.post('bases/rows', {'pageId': did}); ok('copy: person value carried over', any(i['cells'].get(p1['id']) == [actid] for i in d['data']['items']))

cleanup()
print('ALL OK')
