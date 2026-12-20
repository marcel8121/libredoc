#!/usr/bin/env python3
"""Rauchtest Loeschung (DSGVO Art. 17): Zugangsdaten weg, Audit pseudonymisiert, Inhalte bleiben, Deaktivierung bewahrt alles."""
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
# SQL ueber stdin, damit Anfuehrungszeichen (JSON) nicht von der Shell verschluckt werden
q = lambda s: subprocess.run(DC + 'db psql -U libredoc -d libredoc -At', shell=True, input=s, capture_output=True, text=True).stdout.strip()
sh(DC + 'redis redis-cli flushall'); time.sleep(1)
EMAILS = "('weg@pr.test','bleibt@pr.test','namensvetter@pr.test')"
q("delete from spaces where slug='prtest'"); q(f"delete from audit where changes::text like '%@pr.test%' or metadata::text like '%@pr.test%'"); q(f"delete from users where email in {EMAILS} or name='Deleted user'")
o = S(); st, d = o.post('auth/login', {'email': 'admin@example.org', 'password': 'Testpasswort-123!'}); ok('Anmeldung Besitzer', st == 200)
def invite(email, name):
    o.post('workspace/invites/create', {'emails': [email], 'role': 'member', 'groupIds': []})
    iid = q(f"select id from workspace_invitations where email='{email}'"); tok = q(f"select token from workspace_invitations where email='{email}'")
    c = S(); c.post('workspace/invites/accept', {'invitationId': iid, 'name': name, 'password': 'passwort-zwoelf-12', 'token': tok}); c.post('auth/login', {'email': email, 'password': 'passwort-zwoelf-12'})
    return c, q(f"select id from users where email='{email}'")
gone, gid = invite('weg@pr.test', 'Erika Beispiel'); keep, kid = invite('bleibt@pr.test', 'Erika Beispiel'); inv, vid = invite('namensvetter@pr.test', 'Zeuge')
ws = q("select workspace_id from users where id='%s'" % gid)

# --- Daten, die beim Loeschen verschwinden muessen
q(f"insert into user_mfa (user_id, workspace_id, method, secret, is_enabled, backup_codes) values ('{gid}','{ws}','totp','geheim',true,array['x1','x2'])")
q(f"insert into user_tokens (user_id, workspace_id, type, token) values ('{gid}','{ws}','forgot-password','tok-{gid[:8]}')")
exp = time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(time.time() + 3600))
st, d = gone.post('api-keys/create', {'name': 'meiner', 'access': 'read', 'expiresAt': exp}); ok('Person hat API-Schluessel', st == 200, str(d)[:100])
q(f"insert into notifications (user_id, workspace_id, type) values ('{gid}','{ws}','page.updated')")
q(f"insert into audit (workspace_id, actor_id, event, resource_type, resource_id, changes, ip_address, user_agent) values ('{ws}','{gid}','user.login','user','{gid}','{{\"before\":{{\"name\":\"Erika Beispiel\",\"email\":\"weg@pr.test\",\"role\":\"member\"}}}}'::jsonb,'203.0.113.7','Mozilla Test')")
q(f"insert into audit (workspace_id, actor_id, event, resource_type, resource_id, changes, metadata, ip_address) values ('{ws}','{kid}','group.member_added','group','{kid}','{{\"x\":\"weg@pr.test\"}}'::jsonb,'{{\"note\":\"Einladung an weg@pr.test\"}}'::jsonb,'203.0.113.8')")
q(f"insert into audit (workspace_id, actor_id, event, resource_type, resource_id, changes) values ('{ws}','{kid}','user.updated','user','{kid}','{{\"before\":{{\"name\":\"Erika Beispiel\"}}}}'::jsonb)")
st, d = o.post('spaces/create', {'name': 'PR Test', 'slug': 'prtest'}); sid = d['data']['id']
st, d = o.post('spaces/members/add', {'spaceId': sid, 'role': 'writer', 'userIds': [gid], 'groupIds': []})
st, d = gone.post('pages/create', {'spaceId': sid, 'title': 'Seite der Person'}); pid = d['data']['id']
st, d = gone.post('comments/create', {'pageId': pid, 'content': json.dumps({'type': 'doc', 'content': [{'type': 'paragraph', 'content': [{'type': 'text', 'text': 'Kommentar bleibt'}]}]}), 'type': 'page'}); ok('Kommentar der Person', st == 200)
ok('Vorher: Passwort, 2FA, Token, Sitzung, Schluessel, Benachrichtigung vorhanden',
   q(f"select (password is not null) from users where id='{gid}'") == 't' and q(f"select count(*) from user_mfa where user_id='{gid}'") == '1' and q(f"select count(*) from user_tokens where user_id='{gid}'") == '1'
   and int(q(f"select count(*) from user_sessions where user_id='{gid}'")) >= 1 and q(f"select count(*) from api_keys where creator_id='{gid}' and deleted_at is null") == '1' and q(f"select count(*) from notifications where user_id='{gid}'") == '1')

# --- Deaktivieren bewahrt alles (Nachvollziehbarkeit)
st, d = o.post('workspace/members/deactivate', {'userId': gid}); ok('Deaktivieren', st == 200, str(d)[:100])
ok('Deaktiviert: Name und E-Mail bleiben sichtbar', q(f"select name || '|' || email from users where id='{gid}'") == 'Erika Beispiel|weg@pr.test')
ok('Deaktiviert: Audit unveraendert (IP bleibt)', int(q(f"select count(*) from audit where actor_id='{gid}' and ip_address is not null")) >= 1)
ok('Deaktiviert: Sitzungen widerrufen', q(f"select count(*) from user_sessions where user_id='{gid}' and revoked_at is null") == '0')

# --- Loeschen
st, d = o.post('workspace/members/delete', {'userId': gid}); ok('Loeschen', st == 200, str((st, d))[:150])
ok('Pseudonym statt Name und E-Mail', q(f"select name from users where id='{gid}'") == 'Deleted user' and q(f"select email like '%@deleted.docmost.com' from users where id='{gid}'") == 't')
ok('Passwort-Hash entfernt', q(f"select password is null from users where id='{gid}'") == 't')
ok('Weitere Merkmale entfernt (Anmeldezeiten, Sprache)', q(f"select (last_login_at is null and last_active_at is null and locale is null and email_verified_at is null) from users where id='{gid}'") == 't')
ok('2FA (Secret, Backup-Codes) entfernt', q(f"select count(*) from user_mfa where user_id='{gid}'") == '0')
ok('Einmal-Tokens entfernt', q(f"select count(*) from user_tokens where user_id='{gid}'") == '0')
ok('Sitzungen samt IP und Browser entfernt', q(f"select count(*) from user_sessions where user_id='{gid}'") == '0')
ok('API-Schluessel widerrufen', q(f"select count(*) from api_keys where creator_id='{gid}' and deleted_at is null") == '0')
ok('Benachrichtigungen entfernt', q(f"select count(*) from notifications where user_id='{gid}'") == '0')
ok('Audit: IP und Browser der Person entfernt', q(f"select count(*) from audit where actor_id='{gid}' and (ip_address is not null or user_agent is not null)") == '0')
ok('Audit: Ereignisse der Person bleiben (Nachvollziehbarkeit)', int(q(f"select count(*) from audit where actor_id='{gid}'")) >= 1)
ok('Audit: E-Mail-Adresse nirgends im Klartext', q("select count(*) from audit where changes::text like '%weg@pr.test%' or metadata::text like '%weg@pr.test%'") == '0')
ok('Audit: Fremde Eintraege mit der Adresse pseudonymisiert, Rest bleibt', q(f"select metadata->>'note' from audit where event='group.member_added' and actor_id='{kid}'") == 'Einladung an Deleted user' and q(f"select ip_address::text from audit where event='group.member_added' and actor_id='{kid}'").startswith('203.0.113.8'))
ok('Audit: Name im Eintrag zum geloeschten Konto ersetzt', q(f"select changes->'before'->>'name' from audit where event='user.login' and resource_id='{gid}'") == 'Deleted user')
ok('Audit: gleicher Name bei anderer Person bleibt (Namensvetter geschuetzt)', q(f"select changes->'before'->>'name' from audit where event='user.updated' and resource_id='{kid}'") == 'Erika Beispiel')
ev = q(f"select changes::text from audit where event='user.deleted' and resource_id='{gid}'")
ok('Loesch-Ereignis enthaelt weder Name noch E-Mail', 'Erika' not in ev and 'pr.test' not in ev and 'member' in ev, ev)
ok('Seiten und Kommentare bleiben bestehen', q(f"select count(*) from pages where id='{pid}' and creator_id='{gid}'") == '1' and q(f"select count(*) from comments where page_id='{pid}'") == '1')
ok('Andere Person unberuehrt (Passwort, Name)', q(f"select (password is not null) and name='Erika Beispiel' from users where id='{kid}'") == 't')
st, d = gone.post('users/me'); ok('Geloeschte Person ist abgemeldet (401)', st == 401)
st, d = S().post('auth/login', {'email': 'weg@pr.test', 'password': 'passwort-zwoelf-12'}); ok('Anmeldung unmoeglich', st in (400, 401, 403), str(st))
st, d = S().post('auth/login', {'email': 'weg@pr.test', 'password': 'passwort-zwoelf-12'})
# Schutzregeln
st, d = o.post('workspace/members/delete', {'userId': q("select id from users where email='admin@example.org'")}); ok('Sich selbst loeschen verboten (400)', st == 400)

q("delete from spaces where slug='prtest'"); q(f"delete from audit where changes::text like '%Deleted user%' or resource_id in ('{gid}','{kid}','{vid}')"); q(f"delete from users where email in {EMAILS} or name='Deleted user'")
print('ALLES OK')
