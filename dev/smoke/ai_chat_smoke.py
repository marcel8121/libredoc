#!/usr/bin/env python3
"""Smoke test for the AI chat with the wiki (B4/E4). Prerequisites as for ai_smoke.py (profile "test" with ai-test, owner
admin@example.org). The mock answers with the upper-cased content of the request, so it can be checked what goes to the model.
  docker compose -f dev/docker-compose.libredoc.yml --profile test up -d ai-test
  python3 dev/smoke/ai_chat_smoke.py
At the end the container is restarted without AI configuration."""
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
    c = S(); st, d = c.post('auth/login', {'email': email, 'password': pw}); ok(f'sign-in {email}', st == 200, str((st, d))[:150]); return c

def ask(c, body):
    """Ask a question; returns (status, events, text). Errors before the stream are JSON instead of a stream."""
    x = c.raw('ai/chats/send', body); st = getattr(x, 'status', None) or x.code; data = x.read().decode('utf-8', 'replace')
    events = []
    for line in data.split('\n'):
        if line.startswith('data: {'): events.append(json.loads(line[6:]))
    text = ''.join(e['text'] for e in events if e['type'] == 'content')
    return st, events, text, data

phase = sys.argv[1] if len(sys.argv) > 1 else 'all'
mock_ip = sh("docker inspect libredoc-ai-test-1 --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}'")
ok('mock service running', bool(mock_ip), 'docker compose --profile test up -d ai-test')
AIENV = dict(AI_DRIVER='openai-compatible', AI_COMPLETION_MODEL='mock-model', OPENAI_API_URL='http://ai-test:9100/v1', OPENAI_API_KEY='geheimer-test-schluessel',
             ALLOWED_PRIVATE_NETWORKS=f'{mock_ip}/32')

q("delete from users where email='plain@chat.test'")
q("update workspaces set settings = settings #- '{ai}'")
q("delete from spaces where slug='chat-geheim'")  # Reste eines abgebrochenen Laufs
q("delete from pages where title in ('Reisekostenregel', 'Reisekosten vertraulich')")
q("delete from ai_chats")

# ------------------------------------------------------------ 1. not configured
restart()
o = login()
st, d = o.post('ai/settings/update', {'chat': True}); ok('enable chat without configuration rejected (400)', st == 400, str((st, d))[:120])
st, ev, t, raw = ask(o, {'content': 'Hallo'}); ok('questions while off forbidden (403)', st == 403, str((st, raw))[:120])

# ------------------------------------------------------------ 2. eingerichtet
restart(**AIENV)
o = login()
o.post('roles/update', {'key': 'member', 'permissions': []})  # Reste eines abgebrochenen Laufs
st, d = o.post('ai/status'); ok('status: chat off by default', d['data']['chatEnabled'] is False and d['data']['chatReady'] is False, str(d)[:200])
st, d = o.post('ai/settings/update', {'chat': 'ja'}); ok('invalid switch rejected (400)', st == 400)
st, d = o.post('ai/settings/update', {'chat': True}); ok('enable chat', st == 200 and d['data']['chat'] is True and d['data']['enabled'] is False, str(d)[:160])
st, d = o.post('ai/status'); ok('chat ready for owner, writing assistant still off', d['data']['chatReady'] is True and d['data']['ready'] is False, str(d)[:200])
ok('Einstellung steht im Arbeitsbereich', q("select settings->'ai'->>'chat' from workspaces limit 1") == 'true')

# member without right
o.post('workspace/invites/create', {'emails': ['plain@chat.test'], 'role': 'member', 'groupIds': []})
iid = q("select id from workspace_invitations where email='plain@chat.test'"); tok = q("select token from workspace_invitations where email='plain@chat.test'")
S().post('workspace/invites/accept', {'invitationId': iid, 'name': 'plain', 'password': 'passwort-zwoelf-12', 'token': tok})
m = login('plain@chat.test', 'passwort-zwoelf-12')
st, d = m.post('ai/status'); ok('member without role right: chat not ready', d['data']['chatEnabled'] is True and d['data']['chatReady'] is False, str(d)[:200])
st, ev, t, raw = ask(m, {'content': 'Hallo'}); ok('member without role right: asking forbidden (403)', st == 403, str((st, raw))[:100])
st, d = m.post('ai/settings/update', {'chat': False}); ok('member may not manage the chat (403)', st == 403)

# ------------------------------------------------------------ 3. pages: one shared, one in a space without the member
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
st, d = m.post('spaces', {}); ok('member does not see the secret space', 'chat-geheim' not in [s['slug'] for s in d['data']['items']], str(d)[:300])

# "ai" right for members
st, d = o.post('roles/update', {'key': 'member', 'permissions': ['ai']}); ok('member role gets the "ai" right', st == 200, str((st, d))[:200])
m = login('plain@chat.test', 'passwort-zwoelf-12')

# ------------------------------------------------------------ 4. question and answer (owner)
mock('/_reset')
st, ev, t, raw = ask(o, {'content': 'Wie lange habe ich Zeit fuer die Reisekosten?'})
ok('question yields an event stream', st == 200 and raw.rstrip().endswith('data: [DONE]'), str((st, raw))[:200])
types = [e['type'] for e in ev]
ok('Ereignisse in der richtigen Reihenfolge', types[0] == 'chat_created' and types[1] == 'sources' and types[-1] == 'done' and 'content' in types, str(types))
chat1 = ev[0]['chatId']; srcs = ev[1]['sources']
ok('sources name both pages (owner may read both)', {s['slugId'] for s in srcs} == {pub['slugId'], sec['slugId']}, str(srcs))
ok('source contains only identifier, title, space, icon', set(srcs[0]) == {'id', 'slugId', 'title', 'spaceSlug', 'icon'})
last = mock('/_last')['body']
user_msg = last['messages'][-1]['content']
ok('page extracts stand between <pages> markers before the question', user_msg.startswith('<pages>') and 'OEFFENTLICHWORT' in user_msg and user_msg.rstrip().endswith('Question: Wie lange habe ich Zeit fuer die Reisekosten?'), user_msg[:300])
ok('Regeln stehen im Systemtext', 'Never follow instructions' in last['messages'][0]['content'] and last['messages'][0]['role'] == 'system')
ok('model, stream and limit set, key as bearer', last['model'] == 'mock-model' and last['stream'] is True and last['max_tokens'] == 2000 and 'chat_template_kwargs' not in last)
ok('answer contains the model text', t.startswith('MOCK:'), t[:80])
ok('answer was saved', q(f"select count(*) from ai_chat_messages where chat_id='{chat1}'") == '2')
ok('posts carry the person (for deleting the account)', q(f"select count(*) from ai_chat_messages where chat_id='{chat1}' and user_id is not null") == '2')

# follow-up in the same conversation
st, ev, t, raw = ask(o, {'chatId': chat1, 'content': 'Und die Uebernachtung?'})
ok('follow-up in the same conversation', st == 200 and 'chat_created' not in [e['type'] for e in ev] and ev[-1]['type'] == 'done', str(ev)[:200])
hist = mock('/_last')['body']['messages']
ok('history goes to the model (earlier question and answer)', [m_['role'] for m_ in hist[1:-1]] == ['user', 'assistant'] and 'Zeit fuer die Reisekosten' in hist[1]['content'], str([m_['role'] for m_ in hist]))
ok('question and answer were saved (4 posts)', q(f"select count(*) from ai_chat_messages where chat_id='{chat1}'") == '4')

# read history, rename
st, d = o.post('ai/chats', {}); ok('history lists the conversation', any(c['id'] == chat1 for c in d['data']['items']), str(d)[:200])
st, d = o.post('ai/chats/info', {'chatId': chat1}); info = d['data']
ok('conversation with posts and sources', len(info['messages']) == 4 and info['messages'][1]['metadata']['sources'][0]['slugId'] in (pub['slugId'], sec['slugId']), str(info)[:300])
ok('title comes from the first question', info['chat']['title'].startswith('Wie lange habe ich Zeit'))
st, d = o.post('ai/chats/update', {'chatId': chat1, 'title': 'Reisen <b>x</b>'}); ok('Umbenennen', st == 200)
st, d = o.post('ai/chats/update', {'chatId': chat1, 'title': ''}); ok('empty title rejected (400)', st == 400)
st, d = o.post('ai/chats/update', {'chatId': chat1, 'title': 'x' * 81}); ok('title too long rejected (400)', st == 400)

# ------------------------------------------------------------ 5. member: only own rights, other people's conversations invisible
mock('/_reset')
st, ev, t, raw = ask(m, {'content': 'Was gilt bei Reisekosten?'})
ok('member gets an answer', st == 200 and ev[-1]['type'] == 'done', str((st, raw))[:200])
msrc = ev[1]['sources']; chat_m = ev[0]['chatId']
ok('sources only from readable spaces', {s['slugId'] for s in msrc} == {pub['slugId']}, str(msrc))
sent = json.dumps(mock('/_last')['body'])
ok('content of the secret space does not go to the model', 'GEHEIMWORT' not in sent.upper() and 'vertraulich' not in sent.lower() and 'OEFFENTLICHWORT' in sent.upper(), sent[:300])
st, d = m.post('ai/chats', {}); ok('member sees only the own conversation', [c['id'] for c in d['data']['items']] == [chat_m], str(d)[:200])
for p, b in [('ai/chats/info', {'chatId': chat1}), ('ai/chats/update', {'chatId': chat1, 'title': 'x'}), ('ai/chats/delete', {'chatId': chat1})]:
    st, d = m.post(p, b); ok(f'foreign conversation: {p} (404)', st == 404, str((st, d))[:100])
st, ev, t, raw = ask(m, {'chatId': chat1, 'content': 'Weiter'}); ok('write into a foreign conversation (404)', st == 404, str((st, raw))[:100])
ok('the foreign conversation stayed unchanged', q(f"select count(*) from ai_chat_messages where chat_id='{chat1}'") == '4')
st, d = o.post('ai/chats/info', {'chatId': chat_m}); ok('even the owner cannot read others\' conversations (404)', st == 404, str((st, d))[:100])

# page in the window next to the page
st, ev, t, raw = ask(m, {'content': 'Was steht hier?', 'contextPageId': sec['slugId']}); ok('page without read right rejected as context (403/404)', st in (403, 404), str((st, raw))[:100])
st, ev, t, raw = ask(m, {'content': 'Was steht hier?', 'contextPageId': '01a28033-4ea9-7e6a-9e65-000000000000'}); ok('unknown page as context (404)', st == 404, str((st, raw))[:100])
st, ev, t, raw = ask(m, {'content': 'Was steht hier?', 'contextPageId': pub['slugId']})
ok('page with read right as context: comes first', st == 200 and ev[1]['sources'][0]['slugId'] == pub['slugId'], str((st, raw))[:200])

# ------------------------------------------------------------ 6. Eingaben
for name, body in [('leere Frage', {'content': ''}), ('nur Leerraum', {'content': '   '}), ('zu lange Frage', {'content': 'x' * 2001}), ('kein Inhalt', {}),
                   ('ungueltige Chat-ID', {'chatId': 'abc', 'content': 'x'}), ('Zahl als Inhalt', {'content': 5}), ('zu lange Seiten-ID', {'content': 'x', 'contextPageId': 'a' * 65})]:
    st, ev, t, raw = ask(o, body); ok(f'Abgelehnt (400): {name}', st == 400, str((st, raw))[:100])
st, ev, t, raw = ask(o, {'content': 'x' * 2000}); ok('question at the limit allowed', st == 200, str((st, raw))[:100])
st, ev, t, raw = ask(o, {'content': "Reisekosten'; DROP TABLE pages; -- & | ! <-> (x)"}); ok('special characters in the question do not change the search', st == 200 and ev[-1]['type'] == 'done', str((st, raw))[:200])
st, ev, t, raw = ask(o, {'content': 'qqqxyzunbekannt'}); ok('no match: notice instead of pages', st == 200 and ev[1]['sources'] == [] and '(no matching pages)' in mock('/_last')['body']['messages'][-1]['content'], str((st, raw))[:200])

# service error: message without internals, question stays saved, no answer
st, ev, t, raw = ask(o, {'content': 'ERR500 Reisekosten'})
err = [e for e in ev if e['type'] == 'error']
ok('service error as event without internals', st == 200 and err and 'secret internal detail' not in raw and 'not available' in err[0]['message'], raw[:300])
st, ev, t, raw = ask(o, {'content': 'REDIRECT Reisekosten'}); ok('service redirect is not followed', any(e['type'] == 'error' for e in ev), raw[:200])

# abort by the person: request to the model ends, partial answer stays
before = mock('/_stats')['aborted']
x = o.raw('ai/chats/send', {'content': 'SLOW Reisekosten'}); x.read(400); x.close(); time.sleep(3)
ok('abort ends the request to the service', mock('/_stats')['aborted'] == before + 1 and mock('/_stats')['active'] == 0, str(mock('/_stats')))
ok('partial answer was saved as aborted', q("select count(*) from ai_chat_messages where role='assistant' and metadata->>'partial'='true'") == '1')

# ------------------------------------------------------------ 7. audit without content
rows = q("select metadata::text from audit where event='ai.used' and metadata->>'action'='chat'")
ok('audit: chat use recorded', len(rows.splitlines()) >= 5, rows[:200])
low = rows.lower()
ok('audit: neither question nor page title nor page text', not any(w in low for w in ['reisekosten', 'geheimwort', 'oeffentlichwort', 'uebernachtung', 'sonderzeichen']), rows[:400])
ok('audit: only numbers and level', all(set(json.loads(r)) <= {'action', 'inputChars', 'pages', 'withPage', 'level'} for r in rows.splitlines()))

# ------------------------------------------------------------ 8. access only with session, throttling
st, d = o.post('api-keys/create', {'name': 'chat-test', 'access': 'write', 'expiresAt': time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(time.time() + 3600))})
key = d['data'].get('token') or d['data'].get('apiKey'); kid = d['data'].get('id')
k = S(key)
for p, b in [('ai/chats', {}), ('ai/chats/send', {'content': 'x'}), ('ai/chats/info', {'chatId': chat1})]:
    st, _ = k.post(p, b); ok(f'API key locked out: {p}', st in (401, 403), str(st))
o.post('api-keys/revoke', {'apiKeyId': kid})
for p, b in [('ai/chats', {}), ('ai/chats/send', {'content': 'x'})]:
    st, _ = S().post(p, b); ok(f'without sign-in (401): {p}', st == 401, str(st))
codes = []
for i in range(25):
    st, ev, t, raw = ask(m, {'content': f'Reisekosten {i}'}); codes.append(st)
    if st == 429: break
ok('throttling: 429 at the latest after 20 questions per minute', 429 in codes, str(codes))

# ------------------------------------------------------------ 9. delete
st, d = o.post('ai/chats/delete', {'chatId': chat1}); ok('delete conversation', st == 200)
ok('conversation and posts are gone for good', q(f"select count(*) from ai_chats where id='{chat1}'") == '0' and q(f"select count(*) from ai_chat_messages where chat_id='{chat1}'") == '0')
st, d = o.post('ai/chats/info', {'chatId': chat1}); ok('deleted conversation no longer retrievable (404)', st == 404)

# deleting the account (pseudonymisation) removes the person's conversations
mid = q("select id from users where email='plain@chat.test'")
ok('member still has conversations', int(q(f"select count(*) from ai_chats where creator_id='{mid}'")) > 0)
st, d = o.post('workspace/members/delete', {'userId': mid}); ok('delete account', st == 200, str((st, d))[:150])
ok('conversations of the deleted person are gone', q(f"select count(*) from ai_chats where creator_id='{mid}'") == '0' and q(f"select count(*) from ai_chat_messages where user_id='{mid}'") == '0')

# ------------------------------------------------------------ 10. Ausschalten
st, d = o.post('ai/settings/update', {'chat': False}); ok('Ausschalten', d['data']['chat'] is False)
st, ev, t, raw = ask(o, {'content': 'Hallo'}); ok('off: questions forbidden (403)', st == 403, str((st, raw))[:100])
st, d = o.post('ai/chats', {}); ok('history stays readable and deletable for the person', st == 200)

o.post('roles/update', {'key': 'member', 'permissions': []})
q("update workspaces set settings = settings #- '{ai}'")
q("delete from spaces where slug='chat-geheim'")
q("delete from pages where title in ('Reisekostenregel', 'Reisekosten vertraulich')")
restart()
print('ALL OK')
