#!/usr/bin/env python3
"""Rauchtest fuer den Auskunftsbericht (DSGVO Art. 15): Rechte, Rang, Geloeschte, Inhalt, Header, API-Schluessel, Audit, Drosselung."""
import json, subprocess, sys, time, urllib.request, urllib.error, http.cookiejar
B = 'http://localhost:3000/api/'
DC = 'docker compose -f dev/docker-compose.libredoc.yml exec -T '
class S:
    def __init__(s, key=None):
        s.cj = http.cookiejar.CookieJar(); s.o = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.cj)); s.key = key; s.headers = {}; s.raw = b''
    def post(s, p, b=None):
        h = {'content-type': 'application/json'}
        if s.key: h['authorization'] = 'Bearer ' + s.key
        r = urllib.request.Request(B + p, data=json.dumps(b or {}).encode(), headers=h)
        try:
            x = s.o.open(r); s.headers = {k.lower(): v for k, v in x.headers.items()}; s.raw = x.read(); return x.status, json.loads(s.raw or b'null')
        except urllib.error.HTTPError as e:
            s.headers = {k.lower(): v for k, v in e.headers.items()}; s.raw = e.read()
            try: return e.code, json.loads(s.raw or b'null')
            except Exception: return e.code, s.raw
def ok(n, c, x=''):
    print(('OK   ' if c else 'FAIL ') + n, '' if c else x)
    if not c: sys.exit(1)
sh = lambda c: subprocess.run(c, shell=True, capture_output=True, text=True).stdout.strip()
q = lambda s: sh(DC + 'db psql -U libredoc -d libredoc -Atc "' + s + '"')
EMAILS = "('bericht@sr.test','weg@sr.test')"
def cleanup():
    q(f"update pages set creator_id=(select id from users where email='admin@example.org') where creator_id in (select id from users where email in {EMAILS})")
    q(f"delete from audit where resource_id in (select id from users where email in {EMAILS})")
    q(f"delete from users where email in {EMAILS} or name='Deleted user'")
sh(DC + 'redis redis-cli flushall'); time.sleep(1)
cleanup()
o = S(); st, d = o.post('auth/login', {'email': 'admin@example.org', 'password': 'Testpasswort-123!'}); ok('Anmeldung Besitzer', st == 200)
def invite(email, name):
    o.post('workspace/invites/create', {'emails': [email], 'role': 'member', 'groupIds': []})
    iid = q(f"select id from workspace_invitations where email='{email}'"); tok = q(f"select token from workspace_invitations where email='{email}'")
    c = S(); c.post('workspace/invites/accept', {'invitationId': iid, 'name': name, 'password': 'passwort-zwoelf-12', 'token': tok}); c.post('auth/login', {'email': email, 'password': 'passwort-zwoelf-12'})
    return c, q(f"select id from users where email='{email}'")
subj, sid = invite('bericht@sr.test', 'Berta Bericht'); gone, gid = invite('weg@sr.test', 'Gustav Weg')
adminid = q("select id from users where email='admin@example.org'")
h = S(); st, d = h.post('auth/login', {'email': 'h@example.org', 'password': '123456789012'}); ok('Anmeldung Helper (Recht members)', st == 200)
hid = q("select id from users where email='h@example.org'")

# Ein Inhalt, der der Person zugeordnet wird (Titel darf nie im Bericht stehen)
pid = q("select id from pages where deleted_at is null and title is not null and title<>'' limit 1"); ptitle = q(f"select title from pages where id='{pid}'")
q(f"update pages set creator_id='{sid}' where id='{pid}'")
q(f"update users set locale='de-DE' where id='{sid}'")
pw = q(f"select password from users where id='{sid}'"); ok('Test hat einen Passwort-Hash zum Suchen', pw.startswith('$'), pw[:10])

# --- Rechte
st, d = subj.post('privacy/subject-report', {'userId': sid}); ok('Mitglied ohne Recht: 403', st == 403, str((st, d))[:100])
n0 = q("select count(*) from audit where event='user.privacy_report_created'")
st, d = S().post('privacy/subject-report', {'userId': sid}); ok('Ohne Anmeldung: 401', st == 401)
st, d = h.post('privacy/subject-report', {'userId': adminid}); ok('Helper nicht fuer Besitzer (403)', st == 403, str((st, d))[:100])
st, d = h.post('privacy/subject-report', {'userId': hid}); ok('Helper nicht fuer sich selbst (403)', st == 403, str((st, d))[:100])
st, d = o.post('privacy/subject-report', {'userId': 'kein-uuid'}); ok('Ungueltige ID: 400', st == 400)
st, d = o.post('privacy/subject-report', {'userId': '00000000-0000-4000-8000-000000000000'}); ok('Unbekannte ID: 404', st == 404)
st, d = o.post('privacy/subject-report', {}); ok('Ohne ID: 400', st == 400)
ok('Bei Ablehnung kein Audit-Eintrag', q("select count(*) from audit where event='user.privacy_report_created'") == n0)

# --- Bericht
st, d = h.post('privacy/subject-report', {'userId': sid}); ok('Helper erstellt Bericht', st == 200, str((st, d))[:150]); r = d['data'] if 'data' in d else d
raw = h.raw.decode()
ok('Header: nicht zwischenspeichern', 'no-store' in h.headers.get('cache-control', ''), str(h.headers))
ok('Konto: Name, E-Mail, Status, 2FA', r['account']['email'] == 'bericht@sr.test' and r['account']['name'] == 'Berta Bericht' and r['account']['status'] == 'active' and r['account']['twoFactorEnabled'] is False, str(r['account']))
ok('Sitzung mit IP und Browser enthalten', r['sessions']['count'] >= 1 and 'ipAddress' in r['sessions']['items'][0], str(r['sessions'])[:200])
ok('Seite als Verweis ohne Titel', any(i['id'] == pid for i in r['content']['pages']['items']) and ptitle not in raw, ptitle)
ok('Passwort-Hash steht nicht im Bericht', pw not in raw and '$argon2' not in raw and '"password"' not in raw)
ok('Kein Geheimnis-Feld (secret, token, backup) im Bericht', not any(w in json.dumps({k: v for k, v in r.items() if k != 'notes'}).lower() for w in ('secret', 'backupcodes', 'refreshtoken', 'token')))
ok('Hinweise zum Umfang enthalten', len(r['notes']) >= 3)
ok('Audit: Abruf protokolliert (wer, wen)', q(f"select count(*) from audit where event='user.privacy_report_created' and resource_id='{sid}' and metadata->>'requestedBy'='{hid}'") == '1')
ok('Audit ohne Berichtsinhalt (keine E-Mail, kein Name)', q("select count(*) from audit where event='user.privacy_report_created' and (metadata::text like '%sr.test%' or changes::text like '%sr.test%' or metadata::text like '%Berta%')") == '0')
st, d = o.post('privacy/subject-report', {'userId': sid}); r2 = d['data']
ok('Eigener Audit-Eintrag in einem spaeteren Bericht (als betroffene Person)', any(a['event'] == 'user.privacy_report_created' and a['role'] == 'subject' and a['ipAddress'] is None for a in r2['audit']['items']), str(r2['audit'])[:300])
ok('Audit-Eintraege ohne Aenderungsdetails', all(set(a) == {'id', 'event', 'at', 'role', 'resourceType', 'resourceId', 'spaceId', 'ipAddress', 'userAgent'} for a in r2['audit']['items']))

# --- Deaktiviert ja, geloescht nein
st, d = o.post('workspace/members/deactivate', {'userId': sid}); ok('Konto deaktivieren', st == 200, str((st, d))[:100])
st, d = h.post('privacy/subject-report', {'userId': sid}); ok('Deaktiviertes Konto: Bericht moeglich', st == 200 and d['data']['account']['status'] == 'deactivated', str((st, d))[:150])
st, d = o.post('workspace/members/delete', {'userId': gid}); ok('Konto loeschen', st == 200, str((st, d))[:100])
st, d = o.post('privacy/subject-report', {'userId': gid}); ok('Geloeschtes Konto: 404', st == 404, str((st, d))[:100])

# --- API-Schluessel
exp = time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(time.time() + 3600))
st, d = o.post('api-keys/create', {'name': 'sr-read', 'access': 'read', 'expiresAt': exp}); rkey = d['data']['token']; rkid = d['data']['apiKey']['id']
st, d = o.post('api-keys/create', {'name': 'sr-write', 'access': 'write', 'expiresAt': exp}); wkey = d['data']['token']; wkid = d['data']['apiKey']['id']
for name, k in (('Lese-Schluessel', rkey), ('Schreib-Schluessel', wkey)):
    st, d = S(k).post('privacy/subject-report', {'userId': sid}); ok(f'{name} abgelehnt', st in (401, 403), str((st, d))[:100])
for k in (rkid, wkid): o.post('api-keys/revoke', {'apiKeyId': k})

# --- Drosselung (10 je Minute und Person; bisher hat der Helper 2 genutzt)
codes = [h.post('privacy/subject-report', {'userId': sid})[0] for _ in range(12)]
ok('Drosselung nach 10 Berichten (429)', 429 in codes and codes[0] == 200, str(codes))
ok('Gedrosselte Aufrufe schreiben kein Audit', int(q(f"select count(*) from audit where event='user.privacy_report_created' and metadata->>'requestedBy'='{hid}'")) <= 10)

cleanup()
print('ALLES OK')
