#!/usr/bin/env python3
"""Rauchtest fuer Ankuendigungen (B7): Rechte, Zielgruppen, Zeitraum, Archiv, oeffentlicher Abruf, Drosselung, Audit."""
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
clear = lambda: sh(DC + 'redis sh -c "redis-cli --scan --pattern \'throttle:*\' | xargs -r redis-cli del" >/dev/null')
sh(DC + 'redis redis-cli flushall'); time.sleep(1)
q("delete from announcements"); q("delete from users where email='plain@an.test'")
o = S(); st, d = o.post('auth/login', {'email': 'admin@example.org', 'password': 'Testpasswort-123!'}); ok('Anmeldung', st == 200)
o.post('workspace/invites/create', {'emails': ['plain@an.test'], 'role': 'member', 'groupIds': []})
iid = q("select id from workspace_invitations where email='plain@an.test'"); tok = q("select token from workspace_invitations where email='plain@an.test'")
m = S(); m.post('workspace/invites/accept', {'invitationId': iid, 'name': 'plain', 'password': 'passwort-zwoelf-12', 'token': tok}); m.post('auth/login', {'email': 'plain@an.test', 'password': 'passwort-zwoelf-12'})
pub = S()
st, d = o.post('workspace/entitlements'); ok('Feature announcements gemeldet', 'announcements' in d['data']['features'])

st, d = o.post('announcements/create', {'title': 'Nur Mitglieder', 'text': 'Intern', 'audience': 'members', 'color': 'blue'}); ok('Anlegen (Mitglieder)', st == 200, str((st, d))[:200]); a_members = d['data']['id']
st, d = o.post('announcements/create', {'title': 'Fuer alle', 'text': 'Wartung <b>heute</b>\u0000 https://example.org', 'audience': 'everyone', 'color': 'yellow'}); ok('Anlegen (alle)', st == 200); a_all = d['data']['id']
ok('Text wird nur als Text gespeichert, Steuerzeichen entfernt', q(f"select text_content from announcements where id='{a_all}'") == 'Wartung <b>heute</b> https://example.org')
st, d = o.post('announcements/create', {'title': 'Spaeter', 'startsAt': time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(time.time() + 86400))}); ok('Anlegen (geplant)', st == 200); a_later = d['data']['id']
st, d = o.post('announcements/create', {'title': 'x', 'startsAt': '2027-01-02T00:00:00Z', 'endsAt': '2027-01-01T00:00:00Z'}); ok('Ende vor Beginn abgelehnt (400)', st == 400)
for bad in [{'title': ''}, {'title': 'x', 'color': 'pink'}, {'title': 'x', 'audience': 'admins'}, {'title': 'x' * 201}, {'title': 'x', 'text': 'y' * 2001}, {'title': 'x', 'startsAt': 'gestern'}]:
    st, d = o.post('announcements/create', bad); ok(f'Ungueltige Eingabe abgelehnt: {list(bad.items())[-1][0]}', st == 400, str((st, d))[:120])

# Sichtbarkeit
st, d = o.post('announcements/current'); ids = {x['id'] for x in d['data']}; ok('Angemeldet sieht beide aktiven, nicht die geplante', ids == {a_members, a_all}, str(ids))
st, d = m.post('announcements/current'); ok('Mitglied sieht beide aktiven', {x['id'] for x in d['data']} == {a_members, a_all})
st, d = pub.post('announcements/public'); ids = [x['id'] for x in d['data']]; ok('Ohne Anmeldung nur Zielgruppe "Alle"', ids == [a_all], str(d)[:200])
ok('Oeffentliche Antwort ohne Verfasser und Verwaltungsfelder', not ({'creatorId', 'lastUpdatedById', 'workspaceId', 'archivedAt', 'createdAt'} & set(d['data'][0])), str(d['data'][0].keys()))

# Rechte
for name, call in [('list', lambda c: c.post('announcements', {})), ('create', lambda c: c.post('announcements/create', {'title': 'x'})),
                   ('update', lambda c: c.post('announcements/update', {'announcementId': a_all, 'title': 'Hack'})),
                   ('archive', lambda c: c.post('announcements/archive', {'announcementId': a_all, 'archived': True})),
                   ('delete', lambda c: c.post('announcements/delete', {'announcementId': a_all}))]:
    st, d = call(m); ok(f'Mitglied darf nicht: {name} (403)', st == 403, str((st, d))[:100])
st, d = pub.post('announcements', {}); ok('Ohne Anmeldung keine Liste (401)', st == 401)
st, d = pub.post('announcements/create', {'title': 'x'}); ok('Ohne Anmeldung kein Anlegen (401)', st == 401)
ok('Nichts wurde veraendert', q(f"select title from announcements where id='{a_all}'") == 'Fuer alle')

# Aendern, Zeitraum, Archiv
st, d = o.post('announcements/update', {'announcementId': a_all, 'title': 'Fuer alle (neu)', 'endsAt': time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(time.time() + 3600))}); ok('Aendern', st == 200 and d['data']['title'] == 'Fuer alle (neu)', str(d)[:150])
q(f"update announcements set ends_at = now() - interval '1 minute' where id='{a_all}'")
st, d = pub.post('announcements/public'); ok('Abgelaufene Ankuendigung verschwindet', d['data'] == [], str(d))
st, d = o.post('announcements/archive', {'announcementId': a_members, 'archived': True}); ok('Archivieren', st == 200)
st, d = o.post('announcements/current'); ok('Archivierte nicht mehr sichtbar', a_members not in {x['id'] for x in d['data']})
st, d = o.post('announcements', {'archived': True}); ok('Archiv-Liste zeigt sie', a_members in {x['id'] for x in d['data']} and d['data'][0].get('creatorName'), str(d)[:200])
st, d = o.post('announcements/archive', {'announcementId': a_members, 'archived': False}); ok('Wiederherstellen', st == 200)
st, d = o.post('announcements/update', {'announcementId': '00000000-0000-4000-8000-000000000000', 'title': 'x'}); ok('Unbekannte ID 404', st == 404)

# anderer Arbeitsbereich (Scoping): Ankuendigung mit fremder workspace_id darf nicht aenderbar sein
q("insert into workspaces (id, name, hostname) values ('00000000-0000-7000-8000-0000000000aa','Fremd','fremd') on conflict do nothing")
q("insert into announcements (id, workspace_id, type, color, content, title, text_content) values ('00000000-0000-7000-8000-0000000000bb','00000000-0000-7000-8000-0000000000aa','banner','blue','{}','Fremd','x') on conflict do nothing")
st, d = o.post('announcements/update', {'announcementId': '00000000-0000-7000-8000-0000000000bb', 'title': 'gehackt'}); ok('Fremder Arbeitsbereich: nicht aenderbar (404)', st == 404, str((st, d))[:100])
st, d = o.post('announcements/delete', {'announcementId': '00000000-0000-7000-8000-0000000000bb'}); ok('Fremder Arbeitsbereich: nicht loeschbar (404)', st == 404)
q("delete from workspaces where id='00000000-0000-7000-8000-0000000000aa'")

# Audit
ev = q("select event from audit where resource_type='announcement'").split('\n')
ok('Audit: created, updated, archived, unarchived', {'announcement.created', 'announcement.updated', 'announcement.archived', 'announcement.unarchived'} <= set(ev), str(ev))
st, d = o.post('announcements/delete', {'announcementId': a_later}); ok('Loeschen', st == 200)
ok('Audit: deleted', 'announcement.deleted' in q("select event from audit where resource_type='announcement'").split('\n'))

# Drosselung des oeffentlichen Abrufs
clear(); codes = [S().post('announcements/public')[0] for _ in range(125)]
ok('Oeffentlicher Abruf ist begrenzt (429 nach 120/min)', codes.count(200) == 120 and 429 in codes, str((codes.count(200), codes.count(429))))
clear()

# API-Schluessel mit Schreibrecht darf nicht verwalten
exp = time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(time.time() + 3600))
st, d = o.post('api-keys/create', {'name': 'an-test', 'access': 'write', 'expiresAt': exp}); key = d['data']['token']; kid = d['data']['apiKey']['id']
r = urllib.request.Request(B + 'announcements/create', data=json.dumps({'title': 'per Schluessel'}).encode(), headers={'content-type': 'application/json', 'authorization': 'Bearer ' + key})
try: urllib.request.urlopen(r); code = 200
except urllib.error.HTTPError as e: code = e.code
ok('API-Schluessel darf keine Ankuendigung anlegen (403)', code == 403, str(code))
o.post('api-keys/revoke', {'apiKeyId': kid})

q("delete from announcements"); q("delete from users where email='plain@an.test'")
print('ALLES OK')
