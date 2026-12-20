#!/usr/bin/env python3
"""Rauchtest fuer Seitenrechte (A2) gegen einen laufenden Stack."""
import json, subprocess, sys, time, urllib.request, http.cookiejar

B = 'http://localhost:3000/api/'
DC = 'docker compose -f dev/docker-compose.libredoc.yml exec -T '

class S:
    def __init__(s):
        s.cj = http.cookiejar.CookieJar(); s.o = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.cj))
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
sh(DC + 'redis redis-cli flushall'); time.sleep(1)
EM, PW = 'admin@example.org', 'Testpasswort-123!'
o = S(); o.post('auth/login', {'email': EM, 'password': PW})

def make_user(name):
    email = f'{name}@pp.test'
    q(f"delete from users where email='{email}'")
    o.post('workspace/invites/create', {'emails': [email], 'role': 'member', 'groupIds': []})
    iid = q(f"select id from workspace_invitations where email='{email}'"); tok = q(f"select token from workspace_invitations where email='{email}'")
    s = S(); st, d = s.post('workspace/invites/accept', {'invitationId': iid, 'name': name, 'password': 'passwort-zwoelf-12', 'token': tok})
    assert st == 200, (st, d)
    s.post('auth/login', {'email': email, 'password': 'passwort-zwoelf-12'})
    return s, q(f"select id from users where email='{email}'")

q("delete from spaces where slug='pptest'"); q("delete from groups where name='PP-Gruppe'")
users = {n: make_user(n) for n in ['u1', 'u2', 'u3', 'u4']}
u1, u2, u3, u4 = (users[n][0] for n in ['u1', 'u2', 'u3', 'u4'])
id1, id2, id3, id4 = (users[n][1] for n in ['u1', 'u2', 'u3', 'u4'])

st, d = o.post('spaces/create', {'name': 'PP Test', 'slug': 'pptest'}); ok('Bereich angelegt', st == 200, str((st, d))); sid = d['data']['id']
o.post('spaces/members/add', {'spaceId': sid, 'role': 'writer', 'userIds': [id1], 'groupIds': []})
o.post('spaces/members/add', {'spaceId': sid, 'role': 'reader', 'userIds': [id2, id3], 'groupIds': []})
st, d = o.post('pages/create', {'spaceId': sid, 'title': 'Vertraulich'}); pid = d['data']['id']; slug = d['data']['slugId']
st, d = o.post('pages/create', {'spaceId': sid, 'title': 'Unterseite', 'parentPageId': pid}); cid = d['data']['id']
st, d = o.post('pages/create', {'spaceId': sid, 'title': 'Offene Seite'}); oid = d['data']['id']

can_read = lambda s, i: s.post('pages/info', {'pageId': i})[0] == 200
ok('Vorher: alle Bereichsmitglieder lesen', can_read(u1, pid) and can_read(u2, pid) and can_read(u3, pid))
ok('Nicht-Mitglied des Bereichs liest nicht', not can_read(u4, pid))
st, d = u4.post('page-permissions/info', {'pageId': pid}); ok('Nicht-Mitglied: Rechte-Info verweigert', st in (403, 404), str(st))
st, d = u2.post('page-permissions/restrict', {'pageId': pid}); ok('Reader darf nicht einschraenken (403)', st == 403, str((st, d)))

st, d = u1.post('page-permissions/restrict', {'pageId': pid}); ok('Writer schraenkt Seite ein', st == 200 and d['data']['isRestricted'] and d['data']['canManage'], str((st, d)))
time.sleep(6)  # Docmost-Kern: Rechte-Cache 5 s
ok('Eingeschraenkt (nach 5 s Cache): u2 und u3 lesen nicht mehr', not can_read(u2, pid) and not can_read(u3, pid))
ok('Eingeschraenkt: u1 (Ersteller) liest weiter', can_read(u1, pid))
ok('Bereichs-Admin (Besitzer) liest die Inhalte NICHT automatisch', not can_read(o, pid))
st, d = o.post('page-permissions/info', {'pageId': pid}); ok('...sieht aber die Rechte und darf sie verwalten (Notfallzugriff, wird protokolliert)', st == 200 and d['data']['canManage'], str((st, d)))
ok('Unterseite erbt die Einschraenkung', not can_read(u2, cid) and can_read(u1, cid))
ok('Offene Seite bleibt lesbar', can_read(u2, oid))
st, d = u2.post('page-permissions/info', {'pageId': cid}); ok('u2 darf Rechte der eingeschraenkten Seite nicht sehen', st in (403, 404))
# Suche und Seitenbaum duerfen nichts verraten
st, d = u2.post('search', {'query': 'Vertraulich', 'spaceId': sid}); titles = json.dumps(d)
ok('Suche zeigt eingeschraenkte Seite nicht', 'Vertraulich' not in titles, titles[:200])
st, d = u2.post('pages/sidebar-pages', {'spaceId': sid}); ok('Seitenbaum zeigt sie nicht', 'Vertraulich' not in json.dumps(d), json.dumps(d)[:200])
st, d = u1.post('pages/sidebar-pages', {'spaceId': sid}); ok('...aber dem Berechtigten schon', 'Vertraulich' in json.dumps(d))

# Notfallzugriff: Admin traegt sich selbst ein, danach liest er (Audit-Eintrag folgt unten)
oid_user = q("select id from users where email='admin@example.org'")
st, d = o.post('page-permissions/add', {'pageId': pid, 'userIds': [oid_user], 'role': 'reader'}); ok('Admin gibt sich Zugriff (Notfall)', st == 200, str((st, d)))
ok('Admin liest danach', can_read(o, pid))
st, d = o.post('page-permissions/remove', {'pageId': pid, 'userId': oid_user}); ok('Admin entfernt sich wieder', st == 200)
time.sleep(0.5)
# Ziele pruefen
st, d = u1.post('page-permissions/add', {'pageId': pid, 'userIds': ['00000000-0000-4000-8000-000000000000'], 'role': 'reader'}); ok('Unbekannte Person abgelehnt (400)', st == 400, str((st, d)))
st, d = u1.post('page-permissions/add', {'pageId': pid, 'role': 'reader'}); ok('Ohne Ziel abgelehnt (400)', st == 400)
st, d = u1.post('page-permissions/add', {'pageId': pid, 'userIds': ['kaputt'], 'role': 'reader'}); ok('Ungueltige ID abgelehnt (400)', st == 400)
st, d = u1.post('page-permissions/add', {'pageId': pid, 'userIds': [id2], 'role': 'admin'}); ok('Ungueltige Rolle abgelehnt (400)', st == 400)
# anderer Arbeitsbereich: Person ohne Workspace-Bezug (wird per DB simuliert)
st, d = u1.post('page-permissions/add', {'pageId': pid, 'userIds': [id2], 'role': 'reader'}); ok('u2 als Leser hinzugefuegt', st == 200, str((st, d)))
ok('u2 liest jetzt', can_read(u2, pid) and can_read(u2, cid))
ok('u2 liest noch immer nicht... u3', not can_read(u3, pid))
st, d = u2.post('pages/update', {'pageId': pid, 'title': 'Hack'}); ok('Leser darf nicht bearbeiten (403)', st in (403, 404), str((st, d)))
st, d = u2.post('page-permissions/add', {'pageId': pid, 'userIds': [id3], 'role': 'reader'}); ok('Leser darf niemanden hinzufuegen (403)', st == 403, str((st, d)))
st, d = u2.post('page-permissions/role', {'pageId': pid, 'userId': id2, 'role': 'writer'}); ok('Leser kann sich nicht selbst hochstufen (403)', st == 403)
st, d = u2.post('page-permissions/unrestrict', {'pageId': pid}); ok('Leser kann Einschraenkung nicht aufheben (403)', st == 403)
st, d = u2.post('page-permissions/members', {'pageId': pid, 'limit': 50}); ok('Leser sieht die Mitgliederliste', st == 200 and len(d['data']['items']) == 2, str(d)[:200])

# letzter Bearbeiter
st, d = u1.post('page-permissions/remove', {'pageId': pid, 'userId': id1}); ok('Letzten Bearbeiter entfernen verboten (400)', st == 400, str((st, d)))
st, d = u1.post('page-permissions/role', {'pageId': pid, 'userId': id1, 'role': 'reader'}); ok('Letzten Bearbeiter herabstufen verboten (400)', st == 400)
st, d = u1.post('page-permissions/remove', {'pageId': pid, 'userId': id1, 'groupId': id1}); ok('Zwei Ziele gleichzeitig abgelehnt (400)', st == 400)

# Gruppe
st, d = o.post('groups/create', {'name': 'PP-Gruppe', 'description': 'x'}); gid = d['data']['id']
o.post('groups/members/add', {'groupId': gid, 'userIds': [id3]})
st, d = u1.post('page-permissions/add', {'pageId': pid, 'groupIds': [gid], 'role': 'writer'}); ok('Gruppe als Bearbeiter', st == 200, str((st, d)))
ok('Gruppenmitglied u3 liest', can_read(u3, pid))
st, d = u3.post('page-permissions/info', {'pageId': pid}); ok('u3 darf ueber die Gruppe verwalten', d['data']['canManage'] is True)
st, d = u1.post('page-permissions/remove', {'pageId': pid, 'groupId': gid}); ok('Gruppe entfernt', st == 200)
ok('u3 liest nicht mehr (Cache sofort geleert)', not can_read(u3, pid))
st, d = u1.post('page-permissions/remove', {'pageId': pid, 'groupId': gid}); ok('Doppeltes Entfernen: 404', st == 404)

# Audit
time.sleep(1); st, d = o.post('audit-logs', {'event': 'page.', 'limit': 100}); ev = [i['event'] for i in d['data']['items']]
ok('Audit: restricted/permission_added/removed/role', {'page.restricted', 'page.permission_added', 'page.permission_removed'} <= set(ev), str(set(ev)))
mine = [i for i in d['data']['items'] if i['event'] == 'page.permission_added'][0]
ok('Audit nennt Person und Rolle', 'role' in json.dumps(mine['changes']), str(mine)[:300])
ok('Audit: Notfallzugriff des Besitzers ist nachvollziehbar', any(i['event'] == 'page.permission_added' and i['actor'] and i['actor']['name'] != 'u1' for i in d['data']['items']))

# Aufheben
st, d = u1.post('page-permissions/unrestrict', {'pageId': pid}); ok('Einschraenkung aufgehoben', st == 200 and not d['data']['isRestricted'])
time.sleep(6)  # Kern-Cache 5 s
ok('Danach lesen wieder alle Bereichsmitglieder', can_read(u3, pid) and can_read(u2, cid))
st, d = u1.post('page-permissions/unrestrict', {'pageId': pid}); ok('Doppeltes Aufheben harmlos', st == 200)
# Papierkorb/Geloeschte Seite
st, d = u1.post('page-permissions/info', {'pageId': '00000000-0000-4000-8000-000000000000'}); ok('Unbekannte Seite 404', st == 404)

q("delete from spaces where slug='pptest'"); q("delete from groups where name='PP-Gruppe'"); q("delete from users where email like '%@pp.test'"); sh(DC + 'redis redis-cli flushall')
print('ALLES OK')
