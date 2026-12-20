#!/usr/bin/env python3
"""Rauchtest fuer den E-Mail-Versand (Status, Testmail, TLS-Pflicht, Vorlagen): braucht den SMTP-Empfaenger mail-test.
  docker compose -f dev/docker-compose.libredoc.yml --profile test up -d mail-test
Startet libredoc mehrmals mit anderer Mail-Konfiguration neu, am Ende wieder ohne Mailserver."""
import email, json, subprocess, sys, time, urllib.request, urllib.error, http.cookiejar
B = 'http://localhost:3000/api/'
DC = 'docker compose -f dev/docker-compose.libredoc.yml '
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
q = lambda s: sh(DC + 'exec -T db psql -U libredoc -d libredoc -Atc "' + s + '"')
def mails(clear=False):
    r = urllib.request.Request('http://localhost:9200/mails', method='DELETE' if clear else 'GET')
    return json.loads(urllib.request.urlopen(r, timeout=5).read())
def body(m):
    msg = email.message_from_string(m['data'])
    return msg, '\n'.join(p.get_payload(decode=True).decode('utf-8', 'replace') for p in msg.walk() if p.get_content_type() in ('text/plain', 'text/html'))
def restart(**env):
    e = ' '.join(f'{k}={v}' for k, v in env.items())
    sh(f'{e} {DC} up -d --force-recreate libredoc')
    for _ in range(60):
        time.sleep(2)
        try:
            if urllib.request.urlopen('http://localhost:3000/api/health', timeout=3).status == 200: break
        except Exception: pass
    sh(DC + 'exec -T redis redis-cli flushall'); time.sleep(1)
def login(email_, pw):
    c = S(); st, d = c.post('auth/login', {'email': email_, 'password': pw}); ok('Anmeldung ' + email_, st == 200, str((st, d))[:100]); return c

try: mails(clear=True)
except Exception: ok('SMTP-Empfaenger laeuft', False, DC + '--profile test up -d mail-test')
SMTP = dict(MAIL_DRIVER='smtp', SMTP_HOST='mail-test', SMTP_PORT=2525, MAIL_FROM_ADDRESS='libredoc@example.org')

# --- 1. Standard: kein Mailserver
restart()
o = login('admin@example.org', 'Testpasswort-123!'); h = login('h@example.org', '123456789012')
st, d = o.post('mail-settings/status'); s = d['data']
ok('Standard: Treiber log, es wird nichts versendet', s['driver'] == 'log' and s['sends'] is False and s['ready'] is False and 'log-driver' in s['warnings'], str(s))
st, d = o.post('mail-settings/test'); ok('Testmail ohne Mailserver: nicht gesendet', st == 200 and d['data'] == {'sent': False, 'reason': 'not-configured'}, str((st, d)))
st, d = o.post('mail-settings/available'); ok('available = false', d['data'] == {'available': False})
q("delete from users where email='plain@ml.test'")
o.post('workspace/invites/create', {'emails': ['plain@ml.test'], 'role': 'member', 'groupIds': []})
iid = q("select id from workspace_invitations where email='plain@ml.test'"); tok = q("select token from workspace_invitations where email='plain@ml.test'")
m = S(); m.post('workspace/invites/accept', {'invitationId': iid, 'name': 'plain', 'password': 'passwort-zwoelf-12', 'token': tok}); m.post('auth/login', {'email': 'plain@ml.test', 'password': 'passwort-zwoelf-12'})
st, d = m.post('mail-settings/available'); ok('Mitglied darf "available" abfragen (nur ja/nein)', st == 200 and d['data'] == {'available': False})
for n in ('status', 'test'):
    st, d = m.post('mail-settings/' + n); ok(f'Mitglied ohne Recht: {n} (403)', st == 403, str((st, d))[:100])
    st, d = S().post('mail-settings/' + n); ok(f'Ohne Anmeldung: {n} (401)', st == 401)
ok('Nichts gesendet', mails() == [])

# --- 2. SMTP ohne TLS-Pflicht (Testnetz)
restart(**SMTP, SMTP_REQUIRETLS='false')
o = login('admin@example.org', 'Testpasswort-123!'); m = S(); m.post('auth/login', {'email': 'plain@ml.test', 'password': 'passwort-zwoelf-12'})
st, d = o.post('mail-settings/status'); s = d['data']
ok('SMTP bereit, TLS optional (gewarnt), keine Zugangsdaten angezeigt', s['driver'] == 'smtp' and s['ready'] and s['host'] == 'mail-test' and s['port'] == 2525 and s['tls'] == 'starttls-optional' and 'tls-optional' in s['warnings'] and s['hasCredentials'] is False and 'password' not in json.dumps(s).lower(), str(s))
st, d = m.post('mail-settings/available'); ok('available = true', d['data'] == {'available': True})
st, d = o.post('mail-settings/test'); ok('Testmail gesendet', st == 200 and d['data'] == {'sent': True}, str((st, d)))
got = mails(); ok('Mail beim Empfaenger: an die eigene Adresse', len(got) == 1 and got[0]['to'] == ['admin@example.org'], str(got)[:200])
msg, txt = body(got[0]); ok('Absender "LibreDoc <libredoc@example.org>"', 'LibreDoc' in msg['From'] and 'libredoc@example.org' in msg['From'], msg['From'])
ok('Audit: Testmail ohne Adresse und Fehlertext', q("select count(*) from audit where event='workspace.mail_test_sent' and metadata->>'sent'='true' and metadata::text not like '%example.org%'") >= '1')
# Vorlagen: Absendername, Fusszeile, kein "Docmost"
mails(clear=True)
st, d = S().post('auth/forgot-password', {'email': 'plain@ml.test'}); ok('Passwort vergessen angestossen', st == 200, str((st, d))[:100])
got = []
for _ in range(20):
    time.sleep(1); got = mails()
    if got: break
ok('Mail "Passwort vergessen" kommt an', len(got) == 1 and got[0]['to'] == ['plain@ml.test'], str(got)[:200])
msg, txt = body(got[0]); ok('Vorlage und Absender nennen LibreDoc, nicht Docmost', 'Docmost' not in txt and 'Docmost' not in msg['From'] and 'LibreDoc' in msg['From'] and 'LibreDoc' in txt, msg['From'] + ' ' + txt[-200:])
# Einladung
mails(clear=True); q("delete from workspace_invitations where email='neu@ml.test'")
st, d = o.post('workspace/invites/create', {'emails': ['neu@ml.test'], 'role': 'member', 'groupIds': []}); ok('Einladung angelegt', st == 200, str((st, d))[:100])
for _ in range(20):
    time.sleep(1); got = mails()
    if got: break
msg, txt = body(got[0]) if got else (None, '')
ok('Einladung: Betreff und Text nennen LibreDoc', got and 'invited you to LibreDoc' in str(email.header.decode_header(msg['Subject'])[0][0]) and 'Docmost' not in txt, str(msg['Subject'] if msg else got))
q("delete from workspace_invitations where email='neu@ml.test'")

# --- 3. Drosselung der Testmail
mails(clear=True)
codes = [o.post('mail-settings/test')[0] for _ in range(6)]
ok('Drosselung der Testmail (5 je Minute)', codes[:4] == [200] * 4 and 403 in codes, str(codes))

# --- 4. Standard: TLS ist Pflicht, Klartext-Server wird abgelehnt
restart(**SMTP)
o = login('admin@example.org', 'Testpasswort-123!')
st, d = o.post('mail-settings/status'); s = d['data']; ok('TLS standardmaessig Pflicht', s['tls'] == 'starttls-required' and s['warnings'] == ['no-credentials'], str(s))
mails(clear=True)
st, d = o.post('mail-settings/test'); r = d['data']
ok('Server ohne STARTTLS: Versand abgelehnt, kurze Fehlermeldung', st == 200 and r['sent'] is False and r['reason'] == 'failed' and 0 < len(r.get('error', '')) <= 300 and '\n' not in r['error'], str((st, d)))
ok('Es wurde nichts im Klartext zugestellt', mails() == [])
ok('Audit: Fehlschlag ohne Fehlertext', q("select count(*) from audit where event='workspace.mail_test_sent' and metadata->>'reason'='failed' and metadata::text not like '%STARTTLS%'") >= '1')

# --- 5. TLS ganz aus (nur Test): Warnung
restart(**SMTP, SMTP_IGNORETLS='true')
o = login('admin@example.org', 'Testpasswort-123!')
st, d = o.post('mail-settings/status'); ok('SMTP_IGNORETLS: rote Warnung', d['data']['tls'] == 'none' and 'tls-disabled' in d['data']['warnings'], str(d['data']))

# --- Aufraeumen
restart(); q("delete from users where email='plain@ml.test'")
print('ALLES OK')
