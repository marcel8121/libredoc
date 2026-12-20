#!/usr/bin/env python3
"""Rauchtest: Base als CSV exportieren und aus CSV importieren (Rechte, Export-Sperre, Formel-Injektion, Rundlauf, Kodierung, Limits, Audit)."""
import json, subprocess, sys, time, uuid, urllib.request, urllib.error, http.cookiejar
B = 'http://localhost:3000/api/'
DC = 'docker compose -f dev/docker-compose.libredoc.yml exec -T '
class S:
    def __init__(s, key=None):
        s.cj = http.cookiejar.CookieJar(); s.o = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.cj)); s.key = key; s.headers = {}; s.raw = b''
    def _do(s, r):
        if s.key: r.add_header('authorization', 'Bearer ' + s.key)
        try: x = s.o.open(r); s.headers = {k.lower(): v for k, v in x.headers.items()}; s.raw = x.read(); return x.status
        except urllib.error.HTTPError as e: s.headers = {k.lower(): v for k, v in e.headers.items()}; s.raw = e.read(); return e.code
    def post(s, p, b=None):
        st = s._do(urllib.request.Request(B + p, data=json.dumps(b or {}).encode(), headers={'content-type': 'application/json'}))
        try: return st, json.loads(s.raw or b'null')
        except Exception: return st, s.raw
    def upload(s, p, fields, filename, content):
        bd = uuid.uuid4().hex; out = b''
        for k, v in fields.items(): out += f'--{bd}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
        out += f'--{bd}\r\nContent-Disposition: form-data; name="file"; filename="{filename}"\r\nContent-Type: text/csv\r\n\r\n'.encode() + content + f'\r\n--{bd}--\r\n'.encode()
        st = s._do(urllib.request.Request(B + p, data=out, headers={'content-type': f'multipart/form-data; boundary={bd}'}))
        try: return st, json.loads(s.raw or b'null')
        except Exception: return st, s.raw
def ok(n, c, x=''):
    print(('OK   ' if c else 'FAIL ') + n, '' if c else x)
    if not c: sys.exit(1)
sh = lambda c: subprocess.run(c, shell=True, capture_output=True, text=True).stdout.strip()
q = lambda s: sh(DC + 'db psql -U libredoc -d libredoc -Atc "' + s + '"')
sh(DC + 'redis redis-cli flushall'); time.sleep(1)
q("delete from spaces where slug in ('csvtest')"); q("delete from users where email='rd@cs.test'")
o = S(); st, d = o.post('auth/login', {'email': 'admin@example.org', 'password': 'Testpasswort-123!'}); ok('Anmeldung', st == 200)
o.post('workspace/invites/create', {'emails': ['rd@cs.test'], 'role': 'member', 'groupIds': []})
iid = q("select id from workspace_invitations where email='rd@cs.test'"); tok = q("select token from workspace_invitations where email='rd@cs.test'")
rd = S(); rd.post('workspace/invites/accept', {'invitationId': iid, 'name': 'reader', 'password': 'passwort-zwoelf-12', 'token': tok}); rd.post('auth/login', {'email': 'rd@cs.test', 'password': 'passwort-zwoelf-12'})
rdid = q("select id from users where email='rd@cs.test'")
st, d = o.post('spaces/create', {'name': 'CSV Test', 'slug': 'csvtest'}); sid = d['data']['id']
o.post('spaces/members/add', {'spaceId': sid, 'role': 'reader', 'userIds': [rdid], 'groupIds': []})

# --- Quelle
st, d = o.post('bases/create', {'spaceId': sid, 'title': 'Quelle: "Q4"', 'template': 'table'}); pid = d['data']['id']
st, d = o.post('bases/info', {'pageId': pid}); info = d['data']; name_id = next(p['id'] for p in info['properties'] if p['isPrimary'])
def prop(name, typ, opts=None):
    st, d = o.post('bases/properties/create', {'pageId': pid, 'name': name, 'type': typ, **({'typeOptions': opts} if opts else {})}); ok('Eigenschaft ' + name, st == 200, str(d)[:120]); return d['data']
menge = prop('Menge', 'number'); frist = prop('Frist', 'date'); fertig = prop('Fertig', 'checkbox'); link = prop('Link', 'url')
st_opt = prop('Stufe', 'select', {'options': [{'id': 'o1', 'name': 'Hoch', 'color': 'red'}, {'id': 'o2', 'name': '=Formel', 'color': 'gray'}]})
tags = prop('Tags', 'multiSelect', {'options': [{'id': 't1', 'name': 'a', 'color': 'gray'}, {'id': 't2', 'name': 'b', 'color': 'gray'}]})
evil = ["=cmd|' /C calc'!A0", '@SUM(1+1)', '-1+1', '+49 170 123', 'normal; mit Semikolon', 'Zeile1\nZeile2 "zitiert"']
for i, e in enumerate(evil):
    cells = {name_id: e, menge['id']: -5.5 if i == 0 else i, frist['id']: {'start': '2026-12-24'}, link['id']: 'https://example.org/' + str(i)}
    if i % 2 == 0: cells[fertig['id']] = True
    if i == 1: cells[st_opt['id']] = 'o2'; cells[tags['id']] = ['t1', 't2']
    if i == 2: cells[st_opt['id']] = 'o1'
    st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': cells}); ok(f'Zeile {i}', st == 200, str(d)[:150])
n_src = int(q(f"select count(*) from base_rows where page_id='{pid}' and deleted_at is null and cells <> '{{}}'::jsonb"))  # die Vorlage legt 3 leere Zeilen an

# --- Export
st, d = o.post('bases/export-csv', {'pageId': pid}); ok('Export 200', st == 200, str((st, d))[:150])
raw = o.raw; txt = raw.decode('utf-8')
ok('Content-Type CSV, nicht zwischenspeichern, als Anhang', o.headers['content-type'].startswith('text/csv') and 'no-store' in o.headers['cache-control'] and 'attachment' in o.headers['content-disposition'] and o.headers.get('x-content-type-options') == 'nosniff', str(o.headers))
ok('Dateiname: Anfuehrungszeichen und Doppelpunkt entfernt, UTF-8-kodiert', "filename*=UTF-8''Quelle%20Q4.csv" in o.headers['content-disposition'], o.headers['content-disposition'])
ok('UTF-8 mit BOM, Semikolon, Kopfzeile', raw.startswith(b'\xef\xbb\xbf') and txt.lstrip('\ufeff').split('\r\n')[0] == 'Name;Tags;Notizen;Menge;Frist;Fertig;Link;Stufe;Tags 2', txt[:120])
ok("Formelzeichen am Anfang sind entschaerft (=, @, -, +)", all(f"'{e}" in txt for e in evil[:3]) and "'+49 170 123" in txt, txt[:600])
ok("Auch Auswahlnamen sind entschaerft ('=Formel)", "'=Formel" in txt)
ok('Negative Zahl bleibt Zahl (Dezimalkomma, ohne Hochkomma)', ';-5,5;' in txt and "'-5,5" not in txt, txt[:400])
ok('Zeilenumbruch und Anfuehrungszeichen korrekt gequotet', '"Zeile1\nZeile2 ""zitiert"""' in txt and '"normal; mit Semikolon"' in txt)
ok('Auswahl als Name, Mehrfachauswahl als Liste, Checkbox true/false', 'Hoch' in txt and ';a, b' in txt and ';true;' in txt and ';false;' in txt)
st, d = o.post('bases/export-csv', {'pageId': pid, 'delimiter': 'comma'}); ok('Komma-Variante: Punkt als Dezimaltrenner', st == 200 and ',-5.5,' in o.raw.decode() )
st, d = o.post('bases/export-csv', {'pageId': pid, 'delimiter': 'x'}); ok('Ungueltiges Trennzeichen (400)', st == 400)
ok('Audit: Export protokolliert, ohne Inhalt', q("select count(*) from audit where event='base.exported' and metadata->>'format'='csv' and metadata::text not like '%cmd%'") >= '1')

# --- Rundlauf: Export wieder importieren
st, d = o.upload('bases/import-csv', {'spaceId': sid}, 'rundlauf.csv', raw); ok('Import des Exports', st == 200, str((st, d))[:200]); r = d['data']; rid = r['id']
ok('Ergebnis: Zeilen, Spalten, Kodierung, Trennzeichen', r['rows'] == n_src and r['columns'] == 9 and r['encoding'] == 'utf-8' and r['delimiter'] == ';' and not r['truncatedRows'], str(r))
st, d = o.post('bases/info', {'pageId': rid}); props2 = {p['name']: p for p in d['data']['properties']}
ok('Typen erkannt: Zahl, Datum, Checkbox, URL, Name ist Primaerspalte (Text)', props2['Menge']['type'] == 'number' and props2['Frist']['type'] == 'date' and props2['Fertig']['type'] == 'checkbox' and props2['Link']['type'] == 'url' and props2['Name']['isPrimary'] and props2['Name']['type'] == 'text', str({k: v['type'] for k, v in props2.items()}))
ok('Ansicht Tabelle angelegt, Titel aus Dateiname', len(d['data']['views']) == 1 and d['data']['title'] == 'rundlauf', str(d['data']['title']))
st, d = o.post('bases/rows', {'pageId': rid}); texts = sorted(str(list(i['cells'].values())[0]) for i in d['data']['items'] if i['cells'])
nid = props2['Name']['id']; names = sorted(i['cells'].get(nid, '') for i in d['data']['items'])
ok("Text-Rundlauf: Entschaerfung rueckgaengig, Werte gleich", sorted(evil) == names, str(names))
ok('Zahl -5,5 bleibt -5.5', any(i['cells'].get(props2['Menge']['id']) == -5.5 for i in d['data']['items']))
ok('Formeln stehen als Text, nicht als Zahl/Formel', props2['Name']['type'] == 'text')
ok('Import ist ein Audit-Ereignis ohne Zelleninhalt und ohne Dateiendung', q(f"select count(*) from audit where event='base.created' and resource_id='{rid}' and metadata->>'source'='csv' and metadata::text not like '%rundlauf.csv%' and metadata::text not like '%cmd%'") == '1')

# --- Windows-1252, Komma, ohne BOM, Telefonnummern und PLZ bleiben Text
cp = 'Name,Ort,PLZ,Telefon,Betrag\nM\xfcller,K\xf6ln,01067,+49 170 1234,"1.234,56"\nSch\xe4fer,D\xfcsseldorf,40210,0211 99,"2.000,00"\n'.encode('cp1252')
st, d = o.upload('bases/import-csv', {'spaceId': sid, 'title': 'Adressen'}, 'adressen.csv', cp); ok('Windows-1252/Komma importiert', st == 200 and d['data']['encoding'] == 'windows-1252' and d['data']['delimiter'] == ',', str(d)[:200])
aid = d['data']['id']; st, d = o.post('bases/info', {'pageId': aid}); p3 = {p['name']: p['type'] for p in d['data']['properties']}
ok('PLZ und Telefon bleiben Text (fuehrende Null), Betrag ist Zahl', p3['PLZ'] == 'text' and p3['Telefon'] == 'text' and p3['Betrag'] == 'number', str(p3))
st, d = o.post('bases/rows', {'pageId': aid}); ok('Umlaute richtig, 1.234,56 = 1234.56', any(i['cells'].get(next(p['id'] for p in o.post('bases/info', {'pageId': aid})[1]['data']['properties'] if p['name'] == 'Name')) == 'M\xfcller' for i in d['data']['items']) and any(1234.56 in i['cells'].values() for i in d['data']['items']), str(d)[:300])
ok('Titel aus Feld "title"', q(f"select title from pages where id='{aid}'") == 'Adressen')

# --- Gefaehrliche URL-Spalte
st, d = o.upload('bases/import-csv', {'spaceId': sid}, 'u.csv', b'Name;Link\na;https://ok.example\nb;javascript:alert(1)\n'); uid = d['data']['id']
st, d = o.post('bases/info', {'pageId': uid}); lt = next(p['type'] for p in d['data']['properties'] if p['name'] == 'Link')
ok('Spalte mit javascript:-Wert wird nicht als URL-Spalte (Link) erkannt, sondern Text', lt == 'text', lt)
st, d = o.upload('bases/import-csv', {'spaceId': sid}, 'u2.csv', b'Name;Link\na;https://ok.example\nb;http://x.example/y\n'); u2 = d['data']['id']; st, d = o.post('bases/info', {'pageId': u2})
ok('Reine URL-Spalte wird URL', next(p['type'] for p in d['data']['properties'] if p['name'] == 'Link') == 'url')

# --- Rechte
st, d = rd.post('bases/export-csv', {'pageId': pid}); ok('Leser darf exportieren (200)', st == 200)
st, d = rd.upload('bases/import-csv', {'spaceId': sid}, 'x.csv', b'a\n1\n'); ok('Leser darf nicht importieren (403)', st == 403, str((st, d))[:100])
st, d = S().post('bases/export-csv', {'pageId': pid}); ok('Ohne Anmeldung: Export 401', st == 401)
st, d = S().upload('bases/import-csv', {'spaceId': sid}, 'x.csv', b'a\n1\n'); ok('Ohne Anmeldung: Import 401', st == 401)
exp = time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(time.time() + 3600))
st, d = o.post('api-keys/create', {'name': 'csv-read', 'access': 'read', 'expiresAt': exp}); rkey = d['data']['token']; rkid = d['data']['apiKey']['id']
st, d = o.post('api-keys/create', {'name': 'csv-write', 'access': 'write', 'expiresAt': exp}); wkey = d['data']['token']; wkid = d['data']['apiKey']['id']
st, d = S(rkey).post('bases/export-csv', {'pageId': pid}); ok('Lese-Schluessel darf exportieren', st == 200, str((st, d))[:100])
for name, k in (('Lese', rkey), ('Schreib', wkey)):
    st, d = S(k).upload('bases/import-csv', {'spaceId': sid}, 'x.csv', b'a\n1\n'); ok(f'{name}-Schluessel darf nicht importieren (nur Sitzung)', st in (401, 403), str((st, d))[:100])
for k in (rkid, wkid): o.post('api-keys/revoke', {'apiKeyId': k})
st, d = o.post('bases/export-csv', {'pageId': '00000000-0000-4000-8000-000000000000'}); ok('Unbekannte Base: 404', st == 404)
st, d = o.post('bases/export-csv', {'pageId': 'x'}); ok('Ungueltige ID: 400', st == 400)

# --- Export-Sperre (Arbeitsbereich) und Bereich
q("update workspaces set settings = jsonb_set(coalesce(settings,'{}'::jsonb), '{export}', jsonb_build_object('disabled', true))")
ok('Sperre im Arbeitsbereich gesetzt', q("select settings->'export'->>'disabled' from workspaces limit 1") == 'true')
st, d = o.post('bases/export-csv', {'pageId': pid}); ok('Export-Sperre (Arbeitsbereich): 403, auch fuer den Besitzer', st == 403, str((st, d))[:100])
q("update workspaces set settings = settings #- '{export}'")
st, d = o.post('bases/export-csv', {'pageId': pid}); ok('Nach Aufheben wieder erlaubt', st == 200)
q(f"update spaces set settings = jsonb_set(coalesce(settings,'{{}}'::jsonb), '{{export}}', jsonb_build_object('disabled', true)) where id='{sid}'")
ok('Sperre im Bereich gesetzt', q(f"select settings->'export'->>'disabled' from spaces where id='{sid}'") == 'true')
st, d = o.post('bases/export-csv', {'pageId': pid}); ok('Export-Sperre (Bereich): 403', st == 403, str((st, d))[:100])
q(f"update spaces set settings = settings #- '{{export}}' where id='{sid}'")

# --- Import-Grenzen und Fehler
st, d = o.upload('bases/import-csv', {'spaceId': sid}, 'x.pdf', b'a\n1\n'); ok('Falsche Dateiendung (400)', st == 400, str((st, d))[:100])
st, d = o.upload('bases/import-csv', {'spaceId': sid}, 'leer.csv', b''); ok('Leere Datei (400)', st == 400, str((st, d))[:100])
st, d = o.upload('bases/import-csv', {}, 'x.csv', b'a\n1\n'); ok('Ohne Bereich (400)', st == 400, str((st, d))[:100])
st, d = o.upload('bases/import-csv', {'spaceId': '00000000-0000-4000-8000-000000000000'}, 'x.csv', b'a\n1\n'); ok('Unbekannter Bereich: nicht erlaubt', st in (403, 404), str((st, d))[:100])
st, d = o.upload('bases/import-csv', {'spaceId': sid}, 'gross.csv', b'a;b\n' + b'x;y\n' * (5 * 1024 * 1024 // 4 + 10)); ok('Datei ueber 5 MB abgelehnt (413)', st in (400, 413), str((st, d))[:100])
rows = 'a;b\n' + ''.join(f'{i};x\n' for i in range(5100)); st, d = o.upload('bases/import-csv', {'spaceId': sid}, 'viele.csv', rows.encode()); ok('5100 Zeilen: 5000 importiert, Hinweis', st == 200 and d['data']['rows'] == 5000 and d['data']['truncatedRows'] is True, str(d)[:200])
hdr = ';'.join(f'c{i}' for i in range(120)); st, d = o.upload('bases/import-csv', {'spaceId': sid}, 'breit.csv', (hdr + '\n' + ';'.join('1' for _ in range(120)) + '\n').encode()); ok('120 Spalten: 100 importiert, Hinweis', st == 200 and d['data']['columns'] == 100 and d['data']['truncatedColumns'] is True, str(d)[:200])
cnt = q(f"select count(*) from pages where space_id='{sid}' and is_base")
st, d = o.upload('bases/import-csv', {'spaceId': sid}, 'bad.csv', b'\n\n\n'); ok('Nur Leerzeilen: abgelehnt, nichts angelegt', st == 400 and q(f"select count(*) from pages where space_id='{sid}' and is_base") == cnt)

# --- Aufraeumen
q("delete from spaces where slug in ('csvtest')"); q("delete from users where email='rd@cs.test'")
print('ALLES OK')
