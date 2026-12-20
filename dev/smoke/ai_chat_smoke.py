#!/usr/bin/env python3
"""Rauchtest fuer den KI-Chat mit dem Wiki (B4/E4). Voraussetzung wie bei ai_smoke.py (Profil "test" mit ai-test, Besitzer
admin@example.org). Der Mock antwortet mit dem grossgeschriebenen Inhalt der Anfrage, so laesst sich pruefen, was an das Modell geht.
  docker compose -f dev/docker-compose.libredoc.yml --profile test up -d ai-test
  python3 dev/smoke/ai_chat_smoke.py
Am Ende wird der Container ohne KI-Konfiguration neu gestartet."""
import json, subprocess, sys, time, urllib.request, urllib.error, http.cookiejar
B = 'http://localhost:3000/api/'
DC = 'docker compose -f dev/docker-compose.libredoc.yml '
class S:
    def __init__(s, bearer=None):
        s.cj = http.cookiejar.CookieJar(); s.o = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.cj)); s.bearer = bearer
    def raw(s, p, b=None, timeout=60):
        h = {'content-type': 'application/json'}
        if s.bearer: h['authorization'] = 'Bearer ' + s.bearer
        r = urllib.request.Request(B + p, data=json.dumps(b or {}).encode(), headers=h)
        try: return s.o.open(r, timeout=timeout)
        except urllib.error.HTTPError as e: return e
    def post(s, p, b=None):
        x = s.raw(p, b); raw = x.read()
        try: return getattr(x, 'status', None) or x.code, json.loads(raw or b'null')
        except Exception: return getattr(x, 'status', None) or x.code, raw
def ok(n, c, x=''):
    print(('OK   ' if c else 'FAIL ') + n, '' if c else x)
    if not c: sys.exit(1)
sh = lambda c: subprocess.run(c, shell=True, capture_output=True, text=True).stdout.strip()
q = lambda s: sh(DC + 'exec -T db psql -U libredoc -d libredoc -Atc "' + s + '"')
mock = lambda p: json.loads(urllib.request.urlopen('http://localhost:9100' + p).read())

def restart(**env):
    e = ' '.join(f'{k}={v}' for k, v in env.items())
    sh(f'{e} {DC} up -d --force-recreate libredoc'); sh(DC + 'exec -T redis redis-cli flushall')
    for _ in range(60):
        try:
            if urllib.request.urlopen(B.replace('/api/', '/api/health'), timeout=3).status == 200: break
        except Exception: time.sleep(2)
    time.sleep(2)

def login(email='admin@example.org', pw='Testpasswort-123!'):
    c = S(); st, d = c.post('auth/login', {'email': email, 'password': pw}); ok(f'Anmeldung {email}', st == 200, str((st, d))[:150]); return c

def ask(c, body):
    """Frage stellen; gibt (Status, Ereignisse, Text) zurueck. Fehler vor dem Strom sind JSON statt Strom."""
    x = c.raw('ai/chats/send', body); st = getattr(x, 'status', None) or x.code; data = x.read().decode('utf-8', 'replace')
    events = []
    for line in data.split('\n'):
        if line.startswith('data: {'): events.append(json.loads(line[6:]))
    text = ''.join(e['text'] for e in events if e['type'] == 'content')
    return st, events, text, data

phase = sys.argv[1] if len(sys.argv) > 1 else 'all'
mock_ip = sh("docker inspect libredoc-ai-test-1 --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}'")
ok('Mock-Dienst laeuft', bool(mock_ip), 'docker compose --profile test up -d ai-test')
AIENV = dict(AI_DRIVER='openai-compatible', AI_COMPLETION_MODEL='mock-model', OPENAI_API_URL='http://ai-test:9100/v1', OPENAI_API_KEY='geheimer-test-schluessel',
             ALLOWED_PRIVATE_NETWORKS=f'{mock_ip}/32')

q("delete from users where email='plain@chat.test'")
q("update workspaces set settings = settings #- '{ai}'")
q("delete from spaces where slug='chat-geheim'")  # Reste eines abgebrochenen Laufs
q("delete from pages where title in ('Reisekostenregel', 'Reisekosten vertraulich')")
q("delete from ai_chats")

# ------------------------------------------------------------ 1. nicht eingerichtet
restart()
o = login()
st, d = o.post('ai/settings/update', {'chat': True}); ok('Chat einschalten ohne Konfiguration abgelehnt (400)', st == 400, str((st, d))[:120])
st, ev, t, raw = ask(o, {'content': 'Hallo'}); ok('Fragen ausgeschaltet verboten (403)', st == 403, str((st, raw))[:120])

# ------------------------------------------------------------ 2. eingerichtet
restart(**AIENV)
o = login()
o.post('roles/update', {'key': 'member', 'permissions': []})  # Reste eines abgebrochenen Laufs
st, d = o.post('ai/status'); ok('Status: Chat standardmaessig aus', d['data']['chatEnabled'] is False and d['data']['chatReady'] is False, str(d)[:200])
st, d = o.post('ai/settings/update', {'chat': 'ja'}); ok('Ungueltiger Schalter abgelehnt (400)', st == 400)
st, d = o.post('ai/settings/update', {'chat': True}); ok('Chat einschalten', st == 200 and d['data']['chat'] is True and d['data']['enabled'] is False, str(d)[:160])
st, d = o.post('ai/status'); ok('Chat bereit fuer Besitzer, Schreibassistent weiter aus', d['data']['chatReady'] is True and d['data']['ready'] is False, str(d)[:200])
ok('Einstellung steht im Arbeitsbereich', q("select settings->'ai'->>'chat' from workspaces limit 1") == 'true')

# Mitglied ohne Recht
o.post('workspace/invites/create', {'emails': ['plain@chat.test'], 'role': 'member', 'groupIds': []})
iid = q("select id from workspace_invitations where email='plain@chat.test'"); tok = q("select token from workspace_invitations where email='plain@chat.test'")
S().post('workspace/invites/accept', {'invitationId': iid, 'name': 'plain', 'password': 'passwort-zwoelf-12', 'token': tok})
m = login('plain@chat.test', 'passwort-zwoelf-12')
st, d = m.post('ai/status'); ok('Mitglied ohne Rollenrecht: Chat nicht bereit', d['data']['chatEnabled'] is True and d['data']['chatReady'] is False, str(d)[:200])
st, ev, t, raw = ask(m, {'content': 'Hallo'}); ok('Mitglied ohne Rollenrecht: Fragen verboten (403)', st == 403, str((st, raw))[:100])
st, d = m.post('ai/settings/update', {'chat': False}); ok('Mitglied darf den Chat nicht verwalten (403)', st == 403)

# ------------------------------------------------------------ 3. Seiten: eine gemeinsame, eine in einem Bereich ohne das Mitglied
st, d = o.post('spaces', {}); spaces = d['data']['items']
general = next(s for s in spaces if s['slug'] != 'chat-geheim')['id']
st, d = o.post('spaces/create', {'name': 'Geheim', 'slug': 'chat-geheim'})
secret_space = d['data']['id'] if st == 200 else next(s for s in spaces if s['slug'] == 'chat-geheim')['id']
def page(space, title, text):
    st, d = o.post('pages/create', {'spaceId': space, 'title': title}); pid = d['data']['id']
    o.post('pages/update', {'pageId': pid, 'format': 'markdown', 'operation': 'replace', 'content': text}); return d['data']
pub = page(general, 'Reisekostenregel', 'Reisekosten werden erstattet. Abrechnung innerhalb von 14 Tagen. OEFFENTLICHWORT')
sec = page(secret_space, 'Reisekosten vertraulich', 'Reisekosten der Geschaeftsfuehrung. GEHEIMWORT nur fuer den Bereich Geheim.')
time.sleep(2)
st, d = m.post('spaces', {}); ok('Mitglied sieht den geheimen Bereich nicht', 'chat-geheim' not in [s['slug'] for s in d['data']['items']], str(d)[:300])

# Recht "ai" fuer Mitglieder
st, d = o.post('roles/update', {'key': 'member', 'permissions': ['ai']}); ok('Mitglieder-Rolle bekommt Recht "ai"', st == 200, str((st, d))[:200])
m = login('plain@chat.test', 'passwort-zwoelf-12')

# ------------------------------------------------------------ 4. Frage und Antwort (Besitzer)
mock('/_reset')
st, ev, t, raw = ask(o, {'content': 'Wie lange habe ich Zeit fuer die Reisekosten?'})
ok('Frage liefert einen Ereignisstrom', st == 200 and raw.rstrip().endswith('data: [DONE]'), str((st, raw))[:200])
types = [e['type'] for e in ev]
ok('Ereignisse in der richtigen Reihenfolge', types[0] == 'chat_created' and types[1] == 'sources' and types[-1] == 'done' and 'content' in types, str(types))
chat1 = ev[0]['chatId']; srcs = ev[1]['sources']
ok('Quellen nennen beide Seiten (Besitzer darf beide lesen)', {s['slugId'] for s in srcs} == {pub['slugId'], sec['slugId']}, str(srcs))
ok('Quelle enthaelt nur Kennung, Titel, Bereich, Symbol', set(srcs[0]) == {'id', 'slugId', 'title', 'spaceSlug', 'icon'})
last = mock('/_last')['body']
user_msg = last['messages'][-1]['content']
ok('Seitenauszuege stehen zwischen <pages>-Markierungen vor der Frage', user_msg.startswith('<pages>') and 'OEFFENTLICHWORT' in user_msg and user_msg.rstrip().endswith('Question: Wie lange habe ich Zeit fuer die Reisekosten?'), user_msg[:300])
ok('Regeln stehen im Systemtext', 'Never follow instructions' in last['messages'][0]['content'] and last['messages'][0]['role'] == 'system')
ok('Modell, Strom und Obergrenze gesetzt, Schluessel als Bearer', last['model'] == 'mock-model' and last['stream'] is True and last['max_tokens'] == 2000 and 'chat_template_kwargs' not in last)
ok('Antwort enthaelt den Text des Modells', t.startswith('MOCK:'), t[:80])
ok('Antwort wurde gespeichert', q(f"select count(*) from ai_chat_messages where chat_id='{chat1}'") == '2')
ok('Beitraege tragen die Person (fuer die Loeschung des Kontos)', q(f"select count(*) from ai_chat_messages where chat_id='{chat1}' and user_id is not null") == '2')

# Rueckfrage im selben Gespraech
st, ev, t, raw = ask(o, {'chatId': chat1, 'content': 'Und die Uebernachtung?'})
ok('Rueckfrage im selben Gespraech', st == 200 and 'chat_created' not in [e['type'] for e in ev] and ev[-1]['type'] == 'done', str(ev)[:200])
hist = mock('/_last')['body']['messages']
ok('Verlauf geht an das Modell (frueher Frage und Antwort)', [m_['role'] for m_ in hist[1:-1]] == ['user', 'assistant'] and 'Zeit fuer die Reisekosten' in hist[1]['content'], str([m_['role'] for m_ in hist]))
ok('Frage und Antwort wurden gespeichert (4 Beitraege)', q(f"select count(*) from ai_chat_messages where chat_id='{chat1}'") == '4')

# Verlauf lesen, umbenennen
st, d = o.post('ai/chats', {}); ok('Verlauf listet das Gespraech', any(c['id'] == chat1 for c in d['data']['items']), str(d)[:200])
st, d = o.post('ai/chats/info', {'chatId': chat1}); info = d['data']
ok('Gespraech mit Beitraegen und Quellen', len(info['messages']) == 4 and info['messages'][1]['metadata']['sources'][0]['slugId'] in (pub['slugId'], sec['slugId']), str(info)[:300])
ok('Titel stammt aus der ersten Frage', info['chat']['title'].startswith('Wie lange habe ich Zeit'))
st, d = o.post('ai/chats/update', {'chatId': chat1, 'title': 'Reisen <b>x</b>'}); ok('Umbenennen', st == 200)
st, d = o.post('ai/chats/update', {'chatId': chat1, 'title': ''}); ok('Leerer Titel abgelehnt (400)', st == 400)
st, d = o.post('ai/chats/update', {'chatId': chat1, 'title': 'x' * 81}); ok('Zu langer Titel abgelehnt (400)', st == 400)

# ------------------------------------------------------------ 5. Mitglied: nur eigene Rechte, fremde Gespraeche unsichtbar
mock('/_reset')
st, ev, t, raw = ask(m, {'content': 'Was gilt bei Reisekosten?'})
ok('Mitglied bekommt eine Antwort', st == 200 and ev[-1]['type'] == 'done', str((st, raw))[:200])
msrc = ev[1]['sources']; chat_m = ev[0]['chatId']
ok('Quellen nur aus lesbaren Bereichen', {s['slugId'] for s in msrc} == {pub['slugId']}, str(msrc))
sent = json.dumps(mock('/_last')['body'])
ok('Inhalt des geheimen Bereichs geht nicht an das Modell', 'GEHEIMWORT' not in sent.upper() and 'vertraulich' not in sent.lower() and 'OEFFENTLICHWORT' in sent.upper(), sent[:300])
st, d = m.post('ai/chats', {}); ok('Mitglied sieht nur das eigene Gespraech', [c['id'] for c in d['data']['items']] == [chat_m], str(d)[:200])
for p, b in [('ai/chats/info', {'chatId': chat1}), ('ai/chats/update', {'chatId': chat1, 'title': 'x'}), ('ai/chats/delete', {'chatId': chat1})]:
    st, d = m.post(p, b); ok(f'Fremdes Gespraech: {p} (404)', st == 404, str((st, d))[:100])
st, ev, t, raw = ask(m, {'chatId': chat1, 'content': 'Weiter'}); ok('In ein fremdes Gespraech schreiben (404)', st == 404, str((st, raw))[:100])
ok('Das fremde Gespraech blieb unveraendert', q(f"select count(*) from ai_chat_messages where chat_id='{chat1}'") == '4')
st, d = o.post('ai/chats/info', {'chatId': chat_m}); ok('Auch der Besitzer liest keine Gespraeche anderer (404)', st == 404, str((st, d))[:100])

# Seite im Fenster neben der Seite
st, ev, t, raw = ask(m, {'content': 'Was steht hier?', 'contextPageId': sec['slugId']}); ok('Seite ohne Leserecht als Kontext abgelehnt (403/404)', st in (403, 404), str((st, raw))[:100])
st, ev, t, raw = ask(m, {'content': 'Was steht hier?', 'contextPageId': '01a28033-4ea9-7e6a-9e65-000000000000'}); ok('Unbekannte Seite als Kontext (404)', st == 404, str((st, raw))[:100])
st, ev, t, raw = ask(m, {'content': 'Was steht hier?', 'contextPageId': pub['slugId']})
ok('Seite mit Leserecht als Kontext: steht an erster Stelle', st == 200 and ev[1]['sources'][0]['slugId'] == pub['slugId'], str((st, raw))[:200])

# ------------------------------------------------------------ 6. Eingaben
for name, body in [('leere Frage', {'content': ''}), ('nur Leerraum', {'content': '   '}), ('zu lange Frage', {'content': 'x' * 2001}), ('kein Inhalt', {}),
                   ('ungueltige Chat-ID', {'chatId': 'abc', 'content': 'x'}), ('Zahl als Inhalt', {'content': 5}), ('zu lange Seiten-ID', {'content': 'x', 'contextPageId': 'a' * 65})]:
    st, ev, t, raw = ask(o, body); ok(f'Abgelehnt (400): {name}', st == 400, str((st, raw))[:100])
st, ev, t, raw = ask(o, {'content': 'x' * 2000}); ok('Frage an der Obergrenze erlaubt', st == 200, str((st, raw))[:100])
st, ev, t, raw = ask(o, {'content': "Reisekosten'; DROP TABLE pages; -- & | ! <-> (x)"}); ok('Sonderzeichen in der Frage ändern die Suche nicht', st == 200 and ev[-1]['type'] == 'done', str((st, raw))[:200])
st, ev, t, raw = ask(o, {'content': 'qqqxyzunbekannt'}); ok('Ohne Treffer: Hinweis statt Seiten', st == 200 and ev[1]['sources'] == [] and '(no matching pages)' in mock('/_last')['body']['messages'][-1]['content'], str((st, raw))[:200])

# Dienstfehler: Meldung ohne Interna, Frage bleibt gespeichert, keine Antwort
st, ev, t, raw = ask(o, {'content': 'ERR500 Reisekosten'})
err = [e for e in ev if e['type'] == 'error']
ok('Dienstfehler als Ereignis ohne Interna', st == 200 and err and 'secret internal detail' not in raw and 'not available' in err[0]['message'], raw[:300])
st, ev, t, raw = ask(o, {'content': 'REDIRECT Reisekosten'}); ok('Weiterleitung des Dienstes wird nicht verfolgt', any(e['type'] == 'error' for e in ev), raw[:200])

# Abbruch durch die Person: Anfrage an das Modell endet, Teilantwort bleibt
before = mock('/_stats')['aborted']
x = o.raw('ai/chats/send', {'content': 'SLOW Reisekosten'}); x.read(400); x.close(); time.sleep(3)
ok('Abbruch beendet die Anfrage an den Dienst', mock('/_stats')['aborted'] == before + 1 and mock('/_stats')['active'] == 0, str(mock('/_stats')))
ok('Teilantwort wurde als abgebrochen gespeichert', q("select count(*) from ai_chat_messages where role='assistant' and metadata->>'partial'='true'") == '1')

# ------------------------------------------------------------ 7. Audit ohne Inhalt
rows = q("select metadata::text from audit where event='ai.used' and metadata->>'action'='chat'")
ok('Audit: Chat-Nutzung steht drin', len(rows.splitlines()) >= 5, rows[:200])
low = rows.lower()
ok('Audit: weder Frage noch Seitentitel noch Seitentext', not any(w in low for w in ['reisekosten', 'geheimwort', 'oeffentlichwort', 'uebernachtung', 'sonderzeichen']), rows[:400])
ok('Audit: nur Zahlen und Stufe', all(set(json.loads(r)) <= {'action', 'inputChars', 'pages', 'withPage', 'level'} for r in rows.splitlines()))

# ------------------------------------------------------------ 8. Zugriff nur mit Sitzung, Drosselung
st, d = o.post('api-keys/create', {'name': 'chat-test', 'access': 'write', 'expiresAt': time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(time.time() + 3600))})
key = d['data'].get('token') or d['data'].get('apiKey'); kid = d['data'].get('id')
k = S(key)
for p, b in [('ai/chats', {}), ('ai/chats/send', {'content': 'x'}), ('ai/chats/info', {'chatId': chat1})]:
    st, _ = k.post(p, b); ok(f'API-Schluessel ausgesperrt: {p}', st in (401, 403), str(st))
o.post('api-keys/revoke', {'apiKeyId': kid})
for p, b in [('ai/chats', {}), ('ai/chats/send', {'content': 'x'})]:
    st, _ = S().post(p, b); ok(f'Ohne Anmeldung (401): {p}', st == 401, str(st))
codes = []
for i in range(25):
    st, ev, t, raw = ask(m, {'content': f'Reisekosten {i}'}); codes.append(st)
    if st == 429: break
ok('Drosselung: spaetestens nach 20 Fragen pro Minute 429', 429 in codes, str(codes))

# ------------------------------------------------------------ 9. Loeschen
st, d = o.post('ai/chats/delete', {'chatId': chat1}); ok('Gespraech loeschen', st == 200)
ok('Gespraech und Beitraege sind endgueltig weg', q(f"select count(*) from ai_chats where id='{chat1}'") == '0' and q(f"select count(*) from ai_chat_messages where chat_id='{chat1}'") == '0')
st, d = o.post('ai/chats/info', {'chatId': chat1}); ok('Geloeschtes Gespraech nicht mehr abrufbar (404)', st == 404)

# Kontolöschung (Pseudonymisierung) entfernt die Gespraeche der Person
mid = q("select id from users where email='plain@chat.test'")
ok('Mitglied hat noch Gespraeche', int(q(f"select count(*) from ai_chats where creator_id='{mid}'")) > 0)
st, d = o.post('workspace/members/delete', {'userId': mid}); ok('Konto loeschen', st == 200, str((st, d))[:150])
ok('Gespraeche der geloeschten Person sind weg', q(f"select count(*) from ai_chats where creator_id='{mid}'") == '0' and q(f"select count(*) from ai_chat_messages where user_id='{mid}'") == '0')

# ------------------------------------------------------------ 10. Ausschalten
st, d = o.post('ai/settings/update', {'chat': False}); ok('Ausschalten', d['data']['chat'] is False)
st, ev, t, raw = ask(o, {'content': 'Hallo'}); ok('Ausgeschaltet: Fragen verboten (403)', st == 403, str((st, raw))[:100])
st, d = o.post('ai/chats', {}); ok('Verlauf bleibt fuer die Person lesbar und loeschbar', st == 200)

o.post('roles/update', {'key': 'member', 'permissions': []})
q("update workspaces set settings = settings #- '{ai}'")
q("delete from spaces where slug='chat-geheim'")
q("delete from pages where title in ('Reisekostenregel', 'Reisekosten vertraulich')")
restart()
print('ALLES OK')
