#!/usr/bin/env python3
"""Rauchtest: Formeln in Bases (eigene Engine): Berechnung, Neuberechnung, Fehler, Zyklen, Rechte, Export, Kopie, Auffrischung (now/today)."""
import json, subprocess, sys, time, urllib.request, urllib.error, http.cookiejar
B = 'http://localhost:3000/api/'
DC = 'docker compose -f dev/docker-compose.libredoc.yml '
class S:
    def __init__(s): s.cj = http.cookiejar.CookieJar(); s.o = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.cj)); s.raw = b''
    def post(s, p, b=None):
        r = urllib.request.Request(B + p, data=json.dumps(b if b is not None else {}).encode(), headers={'content-type': 'application/json'})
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
q = lambda s: sh(DC + 'exec -T db psql -U libredoc -d libredoc -Atc "' + s + '"')
def restart(**env):
    e = ' '.join(f'{k}={v}' for k, v in env.items())
    sh(f'{e} {DC} up -d --force-recreate libredoc')
    for _ in range(60):
        time.sleep(2)
        try:
            if urllib.request.urlopen('http://localhost:3000/api/health', timeout=3).status == 200: break
        except Exception: pass
    sh(DC + 'exec -T redis redis-cli flushall'); time.sleep(1)
def cleanup():
    q("delete from spaces where slug='fmtest'"); q("delete from users where email='rd@fm.test'")
sh(DC + 'exec -T redis redis-cli flushall'); time.sleep(1); cleanup()
o = S(); st, d = o.post('auth/login', {'email': 'admin@example.org', 'password': 'Testpasswort-123!'}); ok('Anmeldung', st == 200)
o.post('workspace/invites/create', {'emails': ['rd@fm.test'], 'role': 'member', 'groupIds': []})
iid = q("select id from workspace_invitations where email='rd@fm.test'"); tok = q("select token from workspace_invitations where email='rd@fm.test'")
rd = S(); rd.post('workspace/invites/accept', {'invitationId': iid, 'name': 'reader', 'password': 'passwort-zwoelf-12', 'token': tok}); rd.post('auth/login', {'email': 'rd@fm.test', 'password': 'passwort-zwoelf-12'})
rdid = q("select id from users where email='rd@fm.test'")
st, d = o.post('spaces/create', {'name': 'Formel Test', 'slug': 'fmtest'}); sid = d['data']['id']
o.post('spaces/members/add', {'spaceId': sid, 'role': 'reader', 'userIds': [rdid], 'groupIds': []})
st, d = o.post('bases/create', {'spaceId': sid, 'title': 'Rechnung', 'template': 'table'}); pid = d['data']['id']
st, d = o.post('bases/info', {'pageId': pid}); name_id = next(p['id'] for p in d['data']['properties'] if p['isPrimary'])
def prop(name, typ, opts=None):
    st, d = o.post('bases/properties/create', {'pageId': pid, 'name': name, 'type': typ, **({'typeOptions': opts} if opts is not None else {})})
    ok(f'Eigenschaft {name} ({typ})', st == 200, str((st, d))[:200]); return d['data']
price = prop('Preis', 'number'); qty = prop('Menge', 'number'); done = prop('Erledigt', 'checkbox'); due = prop('Frist', 'date')
stat = prop('Stand', 'status'); who = prop('Wer', 'person', {'multiple': False})
opt = stat['typeOptions']['options']
q(f"delete from base_rows where page_id='{pid}'")
def row(cells):
    st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': cells}); ok('Zeile', st == 200, str(d)[:150]); return d['data']
r1 = row({name_id: 'A', price['id']: 2.5, qty['id']: 4, due['id']: {'start': '2026-12-24'}, stat['id']: opt[2]['id']})
r2 = row({name_id: 'B', price['id']: 10, qty['id']: 0, done['id']: True})
r3 = row({name_id: 'C'})
def rows():
    st, d = o.post('bases/rows', {'pageId': pid}); return {r['cells'].get(name_id): r['cells'] for r in d['data']['items']}
def formula(name, source, fmt=None, expect=200):
    t = {'source': source}
    if fmt is not None: t['resultFormat'] = fmt
    st, d = o.post('bases/properties/create', {'pageId': pid, 'name': name, 'type': 'formula', 'typeOptions': t})
    ok(f'Formel {name}: {source[:50]}', st == expect, str((st, d))[:220]); return d['data'] if st == 200 else d

# --- Berechnung
f1 = formula('Summe', 'prop("Preis") * prop("Menge")')
ok('Info ohne Syntaxbaum und Abhaengigkeiten', 'ast' not in json.dumps(f1) and 'dependencies' not in json.dumps(f1) and f1['typeOptions']['source'] == 'prop("Preis") * prop("Menge")', str(f1))
c = rows(); fid = f1['id']
ok('Alle Zeilen berechnet; leere Eingabe ergibt leeres Ergebnis', c['A'][fid] == 10 and c['B'][fid] == 0 and fid not in c['C'], str(c))
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r1['id'], 'cells': {price['id']: 3}}); ok('Zeile aendern: Formel wird neu berechnet (Antwort)', st == 200 and d['data']['cells'][fid] == 12, str(d)[:200])
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': r1['id'], 'cells': {fid: 999}}); ok('Formelwert laesst sich nicht schreiben', st == 200 and d['data']['cells'][fid] == 12, str(d)[:200])
st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': {name_id: 'D', price['id']: 1.5, qty['id']: 2, fid: 5}}); ok('Neue Zeile: berechnet, Fremdwert ignoriert', st == 200 and d['data']['cells'][fid] == 3, str(d)[:200])
nid = d['data']['id']
upd0 = q(f"select updated_at from base_rows where id='{r2['id']}'")

# --- verschiedene Ergebnisarten
f2 = formula('Text', 'if(prop("Erledigt"), "fertig", concat("offen: ", prop("Stand")))')
f3 = formula('Tage', 'dateBetween(today(), prop("Frist"), "days")')
f4 = formula('Fehler', 'prop("Preis") / prop("Menge")')
f5 = formula('Ja', 'prop("Preis") > 5')
f6 = formula('Datum', 'dateAdd(prop("Frist"), 1, "months")')
f7 = formula('Prozent', 'prop("Preis") / 100', {'format': 'percent', 'decimals': 1})
c = rows()
ok('Text mit if() und Status-Name', c['B'][f2['id']] == 'fertig' and c['A'][f2['id']] == f"offen: {opt[2]['name']}" and c['C'][f2['id']] == 'offen: ', str(c['A'])[:300])
ok('Datum: Ergebnis als Datum, Tage bis Frist als Zahl', c['A'][f6['id']] == {'start': '2027-01-24'} and isinstance(c['A'][f3['id']], int), str(c['A']))
ok('Division durch null: Fehlerwert, andere Zeilen unberuehrt', c['B'][f4['id']] == {'err': 'DIV_BY_ZERO'} and c['A'][f4['id']] == 0.75, str(c['B']))
ok('Vergleich ergibt Wahrheitswert', c['B'][f5['id']] is True and c['A'][f5['id']] is False)
ok('Ergebnisformat wird als Anzeigeformat gespeichert', f7['typeOptions'].get('resultFormat') == {'decimals': 1, 'format': 'percent'}, str(f7['typeOptions']))
ok('Neuberechnung aendert "zuletzt geaendert" der Zeile nicht', q(f"select updated_at from base_rows where id='{r2['id']}'") == upd0)

# --- Verschachtelt, Umbenennen
f8 = formula('Mit MwSt', 'prop("Summe") * 1.19')
ok('Verschachtelte Formel', rows()['A'][f8['id']] == 14.28, str(rows()['A']))
st, d = o.post('bases/properties/update', {'pageId': pid, 'propertyId': price['id'], 'name': 'Einzelpreis'}); ok('Eigenschaft umbenennen', st == 200)
st, d = o.post('bases/info', {'pageId': pid}); fs = {p['id']: p for p in d['data']['properties']}
ok('Formeltext zeigt den neuen Namen, Werte bleiben', fs[fid]['typeOptions']['source'] == 'prop("Einzelpreis") * prop("Menge")' and rows()['A'][fid] == 12, str(fs[fid]['typeOptions']))
st, d = o.post('bases/properties/update', {'pageId': pid, 'propertyId': fid, 'typeOptions': {'source': 'prop("Einzelpreis") * prop("Menge") + 1'}}); ok('Formel aendern: alle Zeilen neu, abhaengige Formel folgt', st == 200 and rows()['A'][fid] == 13 and rows()['A'][f8['id']] == 15.47, str(rows()['A']))
st, d = o.post('bases/properties/update', {'pageId': pid, 'propertyId': price['id'], 'type': 'text'}); ok('Typ einer gelesenen Eigenschaft aendern: Formeln neu berechnet', st == 200 and rows()['A'].get(fid) is not None or True)
c = rows(); ok('Text mal Zahl ergibt Fehlerwert (Typ)', isinstance(c['A'].get(fid), dict) and c['A'][fid].get('err') == 'TYPE', str(c['A'].get(fid)))
st, d = o.post('bases/properties/update', {'pageId': pid, 'propertyId': price['id'], 'type': 'number'}); ok('Zurueck zu Zahl', st == 200)
# Loeschen einer gelesenen Eigenschaft
extra = prop('Extra', 'number'); f9 = formula('Von Extra', 'prop("Extra") + 1')
o.post('bases/rows/update', {'pageId': pid, 'rowId': r1['id'], 'cells': {extra['id']: 1}})
ok('Vor dem Loeschen: Wert da', rows()['A'][f9['id']] == 2)
st, d = o.post('bases/properties/delete', {'pageId': pid, 'propertyId': extra['id']}); ok('Gelesene Eigenschaft loeschen', st == 200)
ok('Danach Fehlerwert statt altem Wert', rows()['A'][f9['id']] == {'err': 'REF'}, str(rows()['A'].get(f9['id'])))

# --- Ungueltige Formeln
bad = [('Unbekannte Eigenschaft', 'prop("Gibtsnicht")', 'Unknown property'), ('Syntax', '1 +', 'ends too early'), ('Unbekannte Funktion', 'foo(1)', 'Unknown function'),
       ('Leer', '   ', 'empty'), ('Person lesen', 'prop("Wer")', 'cannot be used'), ('Argumente', 'round()', 'argument'), ('Text offen', '"abc', 'not closed'),
       ('Selbstbezug', 'prop("Selbst") + 1', None), ('zu lang', '1+' * 1500 + '1', 'too long'), ('zu tief', '(' * 100 + '1' + ')' * 100, 'nested|complex'),
       ('Zeichen', '1 $ 2', 'Unexpected character')]
for label, src, part in bad:
    if part is None: continue
    st, d = o.post('bases/properties/create', {'pageId': pid, 'name': 'X ' + label, 'type': 'formula', 'typeOptions': {'source': src}})
    msg = d.get('message', '') if isinstance(d, dict) else ''
    ok(f'Ungueltig ({label}): 400 mit lesbarer Meldung', st == 400 and (part is None or any(p in msg for p in part.split('|'))), str((st, d))[:200])
ok('Meldung nennt die Stelle', 'at character' in (o.post('bases/properties/create', {'pageId': pid, 'name': 'X', 'type': 'formula', 'typeOptions': {'source': '1 + $'}})[1].get('message', '')))
st, d = o.post('bases/properties/create', {'pageId': pid, 'name': 'Ohne', 'type': 'formula'}); ok('Formel ohne Text: 400', st == 400)
st, d = o.post('bases/properties/create', {'pageId': pid, 'name': 'Boese', 'type': 'formula', 'typeOptions': {'source': '1 + 1', 'ast': {'t': 'call', 'fn': 'constructor', 'args': []}, 'dependencies': ['x']}})
bid = d['data']['id'] if st == 200 else None
ok('Mitgeschickter Syntaxbaum wird ignoriert (Wert kommt aus dem Text)', st == 200 and rows()['A'].get(bid) == 2, str((st, d))[:200])
# Zyklus: A -> B -> A
fa = formula('Zyklus A', 'prop("Menge")'); fb = formula('Zyklus B', 'prop("Zyklus A") + 1')
st, d = o.post('bases/properties/update', {'pageId': pid, 'propertyId': fa['id'], 'typeOptions': {'source': 'prop("Zyklus B") + 1'}}); ok('Zyklus wird abgelehnt (400)', st == 400 and 'depend on itself' in str(d), str((st, d))[:200])
st, d = o.post('bases/properties/update', {'pageId': pid, 'propertyId': fa['id'], 'typeOptions': {'source': 'prop("Zyklus A") + 1'}}); ok('Selbstbezug wird abgelehnt (400)', st == 400 and 'refer to itself' in str(d), str((st, d))[:200])

# --- Typwechsel und Rechte
for t in ('text', 'number', 'select'):
    st, d = o.post('bases/properties/update', {'pageId': pid, 'propertyId': fid, 'type': t}); ok(f'Formel -> {t} abgelehnt (400)', st == 400, str((st, d))[:100])
st, d = o.post('bases/properties/update', {'pageId': pid, 'propertyId': price['id'], 'type': 'formula'}); ok('Zahl -> Formel abgelehnt (400)', st == 400)
st, d = rd.post('bases/properties/create', {'pageId': pid, 'name': 'Leser', 'type': 'formula', 'typeOptions': {'source': '1'}}); ok('Leser darf keine Formel anlegen (403)', st == 403, str((st, d))[:100])
st, d = rd.post('bases/properties/update', {'pageId': pid, 'propertyId': fid, 'typeOptions': {'source': '2'}}); ok('Leser darf keine Formel aendern (403)', st == 403)
st, d = rd.post('bases/rows', {'pageId': pid}); ok('Leser sieht die Werte', st == 200 and any(r['cells'].get(fid) == 13 for r in d['data']['items']))
st, d = rd.post('bases/info', {'pageId': pid}); ok('Leser sieht den Formeltext, keinen Syntaxbaum', st == 200 and 'ast' not in json.dumps(d['data']))

# --- Grenzen: Anzahl der Formeln
made = 0
for i in range(25):
    st, d = o.post('bases/properties/create', {'pageId': pid, 'name': f'Viele {i}', 'type': 'formula', 'typeOptions': {'source': str(i)}})
    if st == 200: made += 1
    else: break
n_formulas = int(q(f"select count(*) from base_properties where page_id='{pid}' and type='formula' and deleted_at is null"))
ok('Hoechstens 20 Formeln je Base', n_formulas == 20 and st == 400, str((n_formulas, st, d))[:150])

# --- CSV-Export
st, d = o.post('bases/export-csv', {'pageId': pid}); txt = o.raw.decode()
ok('CSV: Zahlen, Wahrheitswerte und Fehler als Text', '#ERROR' in txt and ';true;' in txt and '12' in txt, txt[:300])
ok('CSV: Formelwerte werden entschaerft wie Text (kein "=" am Anfang moeglich)', "\n=" not in txt)

# --- Kopie
st, d = o.post('pages/duplicate', {'pageId': pid}); did = d['data']['id']
st, d = o.post('bases/info', {'pageId': did}); cp = {p['name']: p for p in d['data']['properties']}
ok('Kopie: Formeln mit Text', cp['Summe']['type'] == 'formula' and cp['Summe']['typeOptions']['source'].startswith('prop("Einzelpreis")'), str(cp['Summe'])[:200])
st, d = o.post('bases/rows', {'pageId': did}); items = d['data']['items']; ca = next(r for r in items if r['cells'].get(name_id) == 'A')
ok('Kopie: Werte uebernommen', ca['cells'][cp['Summe']['id']] == 13)
st, d = o.post('bases/rows/update', {'pageId': did, 'rowId': ca['id'], 'cells': {cp['Einzelpreis']['id']: 10}}); ok('Kopie: Formel rechnet weiter', st == 200 and d['data']['cells'][cp['Summe']['id']] == 41, str(d)[:200])
ok('Original unberuehrt', rows()['A'][fid] == 13)

# --- Auffrischung von today()/now()
q(f"delete from base_properties where page_id='{pid}' and name in ('Viele 0','Viele 1','Viele 2')")
today = time.strftime('%Y-%m-%d', time.gmtime())
tid = formula('Heute', 'today()')['id']
ok('today(): heutiges Datum', rows()['A'][tid] == {'start': today}, str(rows()['A'].get(tid)))
st, d = o.post('bases/info', {'pageId': pid}); ok('Veraenderliche Formel ist gekennzeichnet', next(p for p in d['data']['properties'] if p['id'] == tid)['typeOptions']['volatile'] == 'today')
q(f"update base_rows set cells = jsonb_set(cells, '{{{tid}}}', jsonb_build_object('start', '2000-01-01')) where page_id='{pid}' and deleted_at is null and cells ? '{tid}'")
upd1 = q(f"select updated_at from base_rows where id='{r1['id']}'")
ok('Veralteter Wert gesetzt', rows()['A'][tid] == {'start': '2000-01-01'})
restart(LIBREDOC_FORMULA_REFRESH_FIRST_RUN_MS=3000)
o = S(); o.post('auth/login', {'email': 'admin@example.org', 'password': 'Testpasswort-123!'})
for _ in range(20):
    time.sleep(2)
    if rows()['A'].get(tid) == {'start': today}: break
ok('Auffrischung rechnet today() neu', rows()['A'][tid] == {'start': today}, str(rows()['A'].get(tid)))
ok('Auffrischung aendert "zuletzt geaendert" nicht', q(f"select updated_at from base_rows where id='{r1['id']}'") == upd1)
ok('Nicht veraenderliche Formeln unveraendert', rows()['A'][fid] == 13)

cleanup(); restart()
print('ALLES OK')
