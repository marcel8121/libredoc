#!/usr/bin/env python3
"""Smoke test for cards in a database (comments, checklists, labels, attachments): rights, limits, audit without content, clean-up."""
import json, subprocess, sys, time, urllib.request, urllib.error, http.cookiejar
B = 'http://localhost:3000/api/'
DC = 'docker compose -f dev/docker-compose.libredoc.yml exec -T '
class S:
    def __init__(s, key=None):
        s.cj = http.cookiejar.CookieJar(); s.o = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.cj)); s.key = key
    def post(s, p, b=None):
        h = {'content-type': 'application/json'}
        if s.key: h['authorization'] = 'Bearer ' + s.key
        r = urllib.request.Request(B + p, data=json.dumps(b or {}).encode(), headers=h)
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
q("delete from spaces where slug='cardtest'"); q("delete from users where email in ('rd@ca.test','ed@ca.test','out@ca.test')")
o = S(); st, d = o.post('auth/login', {'email': 'admin@example.org', 'password': 'Testpasswort-123!'}); ok('sign-in', st == 200)
def invite(email, name):
    o.post('workspace/invites/create', {'emails': [email], 'role': 'member', 'groupIds': []})
    iid = q(f"select id from workspace_invitations where email='{email}'"); tok = q(f"select token from workspace_invitations where email='{email}'")
    c = S(); c.post('workspace/invites/accept', {'invitationId': iid, 'name': name, 'password': 'passwort-zwoelf-12', 'token': tok}); c.post('auth/login', {'email': email, 'password': 'passwort-zwoelf-12'})
    return c, q(f"select id from users where email='{email}'")
rd, rdid = invite('rd@ca.test', 'reader'); ed, edid = invite('ed@ca.test', 'editor'); out, outid = invite('out@ca.test', 'outsider')
st, d = o.post('spaces/create', {'name': 'Card Test', 'slug': 'cardtest'}); sid = d['data']['id']
st, d = o.post('spaces/members/add', {'spaceId': sid, 'role': 'reader', 'userIds': [rdid], 'groupIds': []}); ok('reader in space', st == 200)
st, d = o.post('spaces/members/add', {'spaceId': sid, 'role': 'writer', 'userIds': [edid], 'groupIds': []}); ok('editor in space', st == 200)


st, d = o.post('bases/create', {'spaceId': sid, 'title': 'Karten', 'template': 'kanban'}); ok('Kanban base created', st == 200); pid = d['data']['id']
st, d = o.post('bases/info', {'pageId': pid}); info = d['data']; name_id = next(p['id'] for p in info['properties'] if p['isPrimary'])
ok('owner may comment (canComment)', info['permissions']['canComment'] is True)
st, d = rd.post('bases/info', {'pageId': pid}); ok('reader: not edit, not comment (default)', d['data']['permissions'] == {'canEdit': False, 'canComment': False}, str(d['data']['permissions']))
st, d = ed.post('bases/info', {'pageId': pid}); ok('editor may comment', d['data']['permissions']['canComment'] is True)
st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': {name_id: 'Karte 1'}}); r1 = d['data']['id']
st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': {name_id: 'Karte 2'}}); r2 = d['data']['id']
ZERO = '00000000-0000-4000-8000-000000000000'

# ---------------------------------------------------------------- comments (1.1.4)
C = 'bases/cards/comments'
st, d = o.post(C + '/create', {'pageId': pid, 'rowId': r1, 'content': 'Erster\u0000 Kommentar\u202e'}); ok('create comment (control characters removed)', st == 200 and d['data']['content'] == 'Erster Kommentar', str(d)[:200]); c1 = d['data']['id']
ok('author is included', d['data']['author']['name'] == 'admin' or d['data']['author']['id'] == q("select id from users where email='admin@example.org'"), str(d['data']['author']))
for name, body in [('leer', {'content': ''}), ('nur Leerraum', {'content': ' \u0000 '}), ('zu lang', {'content': 'x' * 4001}), ('keine Zeile', {'rowId': 'abc', 'content': 'x'}), ('Zahl', {'content': 5})]:
    st, d = o.post(C + '/create', {'pageId': pid, 'rowId': r1, **body}); ok(f'rejected (400): {name}', st == 400, str((st, d))[:120])
st, d = o.post(C + '/create', {'pageId': pid, 'rowId': ZERO, 'content': 'x'}); ok('unknown card (404)', st == 404)
st, d = o.post(C + '/create', {'pageId': pid, 'rowId': r1, 'content': 'x' * 4000}); ok('comment at the limit allowed', st == 200)
st, d = o.post(C + '/create', {'pageId': pid, 'rowId': r1, 'content': '<script>alert(1)</script> **fett**'}); ok('HTML/Markdown stays text (saved unchanged)', d['data']['content'] == '<script>alert(1)</script> **fett**')

# rights
st, d = rd.post(C + '/create', {'pageId': pid, 'rowId': r1, 'content': 'Leser'}); ok('reader may not comment (403)', st == 403, str((st, d))[:100])
st, d = rd.post(C, {'pageId': pid, 'rowId': r1}); ok('reader may read', st == 200 and len(d['data']['items']) == 3, str(d)[:120])
st, d = out.post(C, {'pageId': pid, 'rowId': r1}); ok('outsiders may not read (403/404)', st in (403, 404), str(st))
st, d = out.post(C + '/create', {'pageId': pid, 'rowId': r1, 'content': 'x'}); ok('outsiders may not comment (403/404)', st in (403, 404))
st, d = S().post(C, {'pageId': pid, 'rowId': r1}); ok('without sign-in (401)', st == 401)
q(f"update spaces set settings = jsonb_set(coalesce(settings, jsonb_build_object()), '{{comments}}', jsonb_build_object('allowViewerComments', true)) where id='{sid}'")
st, d = rd.post('bases/info', {'pageId': pid}); ok('with "readers may comment" in the space: reader may (canComment)', d['data']['permissions'] == {'canEdit': False, 'canComment': True}, str(d['data']['permissions']))
st, d = rd.post(C + '/create', {'pageId': pid, 'rowId': r2, 'content': 'From reader'}); ok('reader comments when allowed', st == 200, str((st, d))[:100]); rc = d['data']['id']
st, d = rd.post(C + '/update', {'pageId': pid, 'commentId': rc, 'content': 'From reader, changed'}); ok('edit own comment', st == 200 and d['data']['content'] == 'From reader, changed' and d['data']['updatedAt'] >= d['data']['createdAt'])
st, d = rd.post(C + '/update', {'pageId': pid, 'commentId': c1, 'content': 'gekapert'}); ok('editing someone else\'s comment forbidden (403)', st == 403)
st, d = ed.post(C + '/update', {'pageId': pid, 'commentId': rc, 'content': 'gekapert'}); ok('even editors may not change others\' comments (403)', st == 403)
st, d = rd.post(C + '/delete', {'pageId': pid, 'commentId': c1}); ok('reader does not delete someone else\'s comment (403)', st == 403)
st, d = ed.post(C + '/delete', {'pageId': pid, 'commentId': rc}); ok('editor may remove someone else\'s comment (moderation)', st == 200)
st, d = rd.post(C + '/create', {'pageId': pid, 'rowId': r2, 'content': 'Noch einer'}); rc2 = d['data']['id']
st, d = rd.post(C + '/delete', {'pageId': pid, 'commentId': rc2}); ok('delete own comment', st == 200)
st, d = rd.post(C + '/delete', {'pageId': pid, 'commentId': rc2}); ok('deleted comment is gone (404)', st == 404)
q(f"update spaces set settings = settings - 'comments' where id='{sid}'")
st, d = rd.post(C + '/update', {'pageId': pid, 'commentId': c1, 'content': 'x'}); ok('comment ID from another database (404/403)', st in (403, 404))
st, d = o.post('bases/create', {'spaceId': sid, 'title': 'Andere', 'template': 'kanban'}); other = d['data']['id']
st, d = o.post(C + '/update', {'pageId': other, 'commentId': c1, 'content': 'x'}); ok('comment not reachable via the wrong database (404)', st == 404)

# overview
st, d = o.post('bases/cards/summary', {'pageId': pid}); items = d['data']['items']
ok('overview counts comments per card', items.get(r1, {}).get('comments') == 3 and r2 not in items, str(items))
st, d = rd.post('bases/cards/summary', {'pageId': pid}); ok('reader sees the overview', st == 200)
st, d = out.post('bases/cards/summary', {'pageId': pid}); ok('outsiders not (403/404)', st in (403, 404))

# API key: read yes, write no
exp = time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime(time.time() + 3600))
st, d = o.post('api-keys/create', {'name': 'cd-read', 'access': 'read', 'expiresAt': exp}); rkey = d['data']['token']; rkid = d['data']['apiKey']['id']
k = S(rkey)
st, d = k.post(C, {'pageId': pid, 'rowId': r1}); ok('read-only API key may read comments', st == 200)
st, d = k.post('bases/cards/summary', {'pageId': pid}); ok('... and the overview', st == 200)
for p, b in [(C + '/create', {'pageId': pid, 'rowId': r1, 'content': 'x'}), (C + '/update', {'pageId': pid, 'commentId': c1, 'content': 'x'}), (C + '/delete', {'pageId': pid, 'commentId': c1})]:
    st, d = k.post(p, b); ok(f'API key may not write: {p}', st in (401, 403), str(st))
o.post('api-keys/revoke', {'apiKeyId': rkid})

# audit without text
rows = q("select metadata::text from audit where event in ('base.comment_created','base.comment_deleted')")
ok('audit: comments logged, without text', len(rows.splitlines()) >= 5 and 'Kommentar' not in rows and 'script' not in rows and 'Leser' not in rows, rows[:300])

# clean up: deleting a row removes its comments
ok('before deleting: comments present', int(q(f"select count(*) from libredoc_base_row_comments where row_id='{r1}'")) == 3)
st, d = o.post('bases/rows/delete', {'pageId': pid, 'rowIds': [r1]}); ok('delete row', st == 200)
ok('the row\'s comments are gone too', int(q(f"select count(*) from libredoc_base_row_comments where row_id='{r1}'")) == 0)
st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': {name_id: 'Karte 3'}}); r3 = d['data']['id']
o.post(C + '/create', {'pageId': pid, 'rowId': r3, 'content': 'bleibt nicht'})


# ---------------------------------------------------------------- change columns (options) individually (1.1.12)
OP = 'bases/properties/options'
st, d = o.post('bases/info', {'pageId': pid}); stat = next(p for p in d['data']['properties'] if p['name'] == 'Status'); sid_ = stat['id']; names = lambda pr: [x['name'] for x in pr['typeOptions']['options']]
n0 = names(stat)
st, d = o.post(OP, {'pageId': pid, 'propertyId': sid_, 'op': 'add', 'name': '  Pau\u0000siert '}); ok('add column (cleaned)', st == 200 and names(d['data']) == n0 + ['Pausiert'], str(d)[:200])
ok('select has no levels', 'category' not in d['data']['typeOptions']['options'][-1])
new_id = d['data']['typeOptions']['options'][-1]['id']
st, d = o.post(OP, {'pageId': pid, 'propertyId': sid_, 'op': 'rename', 'optionId': new_id, 'name': 'Wartet'}); ok('rename', st == 200 and names(d['data'])[-1] == 'Wartet')
st, d = o.post(OP, {'pageId': pid, 'propertyId': sid_, 'op': 'move', 'optionId': new_id, 'direction': -1}); ok('move left', st == 200 and names(d['data'])[-2] == 'Wartet')
st, d = o.post(OP, {'pageId': pid, 'propertyId': sid_, 'op': 'move', 'optionId': new_id, 'direction': 2}); ok('invalid direction (400)', st == 400)
st, d = o.post(OP, {'pageId': pid, 'propertyId': sid_, 'op': 'add', 'name': '  '}); ok('empty name (400)', st == 400)
st, d = o.post(OP, {'pageId': pid, 'propertyId': sid_, 'op': 'bogus'}); ok('unknown change (400)', st == 400)
st, d = o.post(OP, {'pageId': pid, 'propertyId': sid_, 'op': 'rename', 'optionId': 'gibtesnicht', 'name': 'x'}); ok('unknown column (404)', st == 404)
st, d = o.post(OP, {'pageId': pid, 'propertyId': name_id, 'op': 'add', 'name': 'x'}); ok('text field has no columns (400)', st == 400)
st, d = o.post(OP, {'pageId': pid, 'propertyId': 'p_gibtesnicht', 'op': 'add', 'name': 'x'}); ok('unknown property (404)', st == 404)
st, d = o.post(OP, {'pageId': other, 'propertyId': sid_, 'op': 'add', 'name': 'x'}); ok('property via the wrong database (404)', st == 404)
for who, label in [(rd, 'Leser'), (out, 'Fremde')]:
    st, d = who.post(OP, {'pageId': pid, 'propertyId': sid_, 'op': 'add', 'name': 'x'}); ok(f'{label} may not change columns', st in (403, 404), str(st))
st, d = S().post(OP, {'pageId': pid, 'propertyId': sid_, 'op': 'add', 'name': 'x'}); ok('without sign-in (401)', st == 401)
st, d = o.post('api-keys/create', {'name': 'cd-w', 'access': 'write', 'expiresAt': exp}); wkey = d['data']['token']; wkid = d['data']['apiKey']['id']
st, d = S(wkey).post(OP, {'pageId': pid, 'propertyId': sid_, 'op': 'add', 'name': 'x'}); ok('API key may not change columns', st in (401, 403), str(st)); o.post('api-keys/revoke', {'apiKeyId': wkid})
# concurrently: each person adds a different column, none is lost
import concurrent.futures
def addcol(i): return o.post(OP, {'pageId': pid, 'propertyId': sid_, 'op': 'add', 'name': f'Par{i}'})[0]
with concurrent.futures.ThreadPoolExecutor(8) as ex: codes = list(ex.map(addcol, range(12)))
st, d = o.post('bases/info', {'pageId': pid}); cur = names(next(p for p in d['data']['properties'] if p['id'] == sid_))
ok('all 12 concurrently added columns are kept', all(c == 200 for c in codes) and all(f'Par{i}' in cur for i in range(12)), str((codes, cur)))
# removing clears the cards
stat_cur = next(p for p in d['data']['properties'] if p['id'] == sid_); opt_ids = {x['name']: x['id'] for x in stat_cur['typeOptions']['options']}
st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': {name_id: 'Karte in Wartet', sid_: opt_ids['Wartet']}}); rw = d['data']['id']
st, d = o.post(OP, {'pageId': pid, 'propertyId': sid_, 'op': 'remove', 'optionId': opt_ids['Wartet']}); ok('remove column', st == 200 and 'Wartet' not in names(d['data']))
st, d = o.post('bases/rows', {'pageId': pid}); card = next(r for r in d['data']['items'] if r['id'] == rw); ok('card of the removed column has no status any more (stays erhalten)', sid_ not in card['cells'], str(card['cells']))
st, d = o.post('bases/rows/update', {'pageId': pid, 'rowId': rw, 'cells': {sid_: opt_ids['Wartet']}}); ok('removed column can no longer be selected', sid_ not in d['data']['cells'], str(d)[:150])

# ---------------------------------------------------------------- checklists (1.1.5)
L = 'bases/cards/checklists'
st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': {name_id: 'Karte CL'}}); rc_ = d['data']['id']
st, d = o.post(L + '/create', {'pageId': pid, 'rowId': rc_, 'title': '  Vor der \u202eReise '}); ok('create checklist (title cleaned)', st == 200 and d['data']['title'] == 'Vor der Reise' and d['data']['items'] == [], str(d)[:160]); l1 = d['data']['id']
st, d = o.post(L + '/create', {'pageId': pid, 'rowId': rc_}); ok('without title: default title', st == 200 and d['data']['title'] == 'Checklist'); l2 = d['data']['id']
st, d = o.post(L + '/create', {'pageId': pid, 'rowId': rc_, 'title': 'x' * 201}); ok('title too long (400)', st == 400)
st, d = o.post(L + '/create', {'pageId': pid, 'rowId': ZERO}); ok('unknown card (404)', st == 404)
st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l1, 'addItem': {'text': ' Koffer\u0000  packen '}}); ok('add item (cleaned)', st == 200 and [i['text'] for i in d['data']['items']] == ['Koffer packen'], str(d)[:200]); it1 = d['data']['items'][0]['id']
st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l1, 'addItem': {'text': 'Ticket <b>buchen</b>'}}); it2 = d['data']['items'][1]['id']; ok('text stays text', d['data']['items'][1]['text'] == 'Ticket <b>buchen</b>')
st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l1, 'updateItem': {'id': it1, 'done': True}}); ok('tick', st == 200 and d['data']['items'][0]['done'] is True and d['data']['items'][1]['done'] is False)
st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l1, 'updateItem': {'id': it2, 'text': 'Ticket drucken'}}); ok('rename item', d['data']['items'][1]['text'] == 'Ticket drucken')
st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l1, 'updateItem': {'id': it2, 'done': 'ja'}}); ok('tick only with a real boolean (400)', st == 400)
st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l1, 'updateItem': {'id': 'gibtesnicht', 'done': True}}); ok('unknown item (400)', st == 400, str((st, d))[:120])
st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l1, 'addItem': {'text': '  '}}); ok('empty item (400)', st == 400)
st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l1, 'title': 'Reise 2027'}); ok('change title', st == 200 and d['data']['title'] == 'Reise 2027' and len(d['data']['items']) == 2)
for i in range(98):
    st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l2, 'addItem': {'text': f'P{i}'}})
ok('up to 100 items per checklist', st == 200 and len(d['data']['items']) == 98)
o.post(L + '/update', {'pageId': pid, 'checklistId': l2, 'addItem': {'text': 'P98'}}); st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l2, 'addItem': {'text': 'P99'}}); ok('100th item geht', st == 200 and len(d['data']['items']) == 100)
st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l2, 'addItem': {'text': 'zu viel'}}); ok('101st item rejected (400)', st == 400)
st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l2, 'deleteItemId': d and None or 'x'}); ok('remove item: unknown (400)', st == 400)
st, d = o.post(L, {'pageId': pid, 'rowId': rc_}); ok('list of checklists', st == 200 and [c['id'] for c in d['data']['items']] == [l1, l2], str(d)[:120])
# concurrent ticks do not overwrite each other
import concurrent.futures
st, d = o.post(L + '/create', {'pageId': pid, 'rowId': rc_, 'title': 'Parallel'}); l3 = d['data']['id']
def add(i): return S_.post(L + '/update', {'pageId': pid, 'checklistId': l3, 'addItem': {'text': f'Z{i}'}})[0]
S_ = o
with concurrent.futures.ThreadPoolExecutor(8) as ex: codes = list(ex.map(add, range(16)))
st, d = o.post(L, {'pageId': pid, 'rowId': rc_}); par = next(c for c in d['data']['items'] if c['id'] == l3)
ok('all 16 concurrent changes go through (row lock)', all(c == 200 for c in codes) and len(par['items']) == 16, str((codes, len(par['items']))))
# rights
st, d = rd.post(L, {'pageId': pid, 'rowId': rc_}); ok('reader may read checklists', st == 200 and len(d['data']['items']) == 3)
for p, b in [(L + '/create', {'pageId': pid, 'rowId': rc_}), (L + '/update', {'pageId': pid, 'checklistId': l1, 'updateItem': {'id': it1, 'done': False}}), (L + '/delete', {'pageId': pid, 'checklistId': l1})]:
    st, d = rd.post(p, b); ok(f'reader may not change: {p}', st == 403, str((st, d))[:100])
    st, d = out.post(p, b); ok(f'outsiders: {p}', st in (403, 404), str(st))
st, d = out.post(L, {'pageId': pid, 'rowId': rc_}); ok('outsiders may not read', st in (403, 404))
st, d = ed.post(L + '/update', {'pageId': pid, 'checklistId': l1, 'updateItem': {'id': it1, 'done': False}}); ok('editor may change', st == 200)
st, d = o.post(L + '/update', {'pageId': other, 'checklistId': l1, 'title': 'x'}); ok('checklist not reachable via the wrong database (404)', st == 404)
st, d = S().post(L, {'pageId': pid, 'rowId': rc_}); ok('without sign-in (401)', st == 401)
# overview
st, d = o.post('bases/cards/summary', {'pageId': pid}); sm = d['data']['items'][rc_]
ok('overview: done/total across all checklists', sm['checklistTotal'] == 2 + 100 + 16 and sm['checklistDone'] == 0 and sm['comments'] == 0, str(sm))
st, d = o.post(L + '/update', {'pageId': pid, 'checklistId': l1, 'updateItem': {'id': it1, 'done': True}}); st, d = o.post('bases/cards/summary', {'pageId': pid}); ok('overview counts ticks', d['data']['items'][rc_]['checklistDone'] == 1)
# API key
st, d = o.post('api-keys/create', {'name': 'cd-read2', 'access': 'read', 'expiresAt': exp}); rkey = d['data']['token']; rkid = d['data']['apiKey']['id']
k = S(rkey); st, d = k.post(L, {'pageId': pid, 'rowId': rc_}); ok('read-only API key may read checklists', st == 200)
for p, b in [(L + '/create', {'pageId': pid, 'rowId': rc_}), (L + '/update', {'pageId': pid, 'checklistId': l1, 'title': 'x'}), (L + '/delete', {'pageId': pid, 'checklistId': l1})]:
    st, d = k.post(p, b); ok(f'API key may not write: {p}', st in (401, 403), str(st))
o.post('api-keys/revoke', {'apiKeyId': rkid})
# delete
st, d = o.post(L + '/delete', {'pageId': pid, 'checklistId': l2}); ok('delete checklist', st == 200)
st, d = o.post(L + '/delete', {'pageId': pid, 'checklistId': l2}); ok('again: 404', st == 404)
ok('before deleting the card: checklists present', int(q(f"select count(*) from libredoc_base_row_checklists where row_id='{rc_}'")) == 2)
st, d = o.post('bases/rows/delete', {'pageId': pid, 'rowIds': [rc_]}); ok('delete card', st == 200)
ok('the card\'s checklists are gone too', int(q(f"select count(*) from libredoc_base_row_checklists where row_id='{rc_}'")) == 0)


# ---------------------------------------------------------------- attachments (1.1.7)
import uuid, urllib.parse
F = 'bases/cards/files'
def upload(c, page_id, row_id, name, data, mime='text/plain', fields_first=True, timeout=120):
    b = uuid.uuid4().hex
    def part(n, v): return (f'--{b}\r\nContent-Disposition: form-data; name="{n}"\r\n\r\n{v}\r\n').encode()
    filepart = (f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: {mime}\r\n\r\n').encode() + data + b'\r\n'
    body = (part('pageId', page_id) + part('rowId', row_id) + filepart if fields_first else filepart + part('pageId', page_id) + part('rowId', row_id)) + f'--{b}--\r\n'.encode()
    h = {'content-type': f'multipart/form-data; boundary={b}'}
    if c.key: h['authorization'] = 'Bearer ' + c.key
    r = urllib.request.Request(B + F + '/upload', data=body, headers=h)
    try: x = c.o.open(r, timeout=timeout)
    except urllib.error.HTTPError as e: x = e
    raw = x.read(); code = getattr(x, 'status', None) or x.code
    try: return code, json.loads(raw or b'null')
    except Exception: return code, raw
def download(c, url):
    r = urllib.request.Request(B.replace('/api/', '') + url, headers={'authorization': 'Bearer ' + c.key} if c.key else {})
    try: x = c.o.open(r, timeout=60)
    except urllib.error.HTTPError as e: x = e
    return (getattr(x, 'status', None) or x.code), dict(x.headers), x.read()
def on_disk(path): return subprocess.run(DC + f'libredoc test -e "/app/data/storage/{path}"', shell=True).returncode == 0

st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': {name_id: 'Karte Dateien'}}); rf = d['data']['id']
st, d = upload(o, pid, rf, 'Plan.txt', b'Hallo Anhang'); ok('upload file', st == 200 and d['data']['fileName'] == 'Plan.txt' and d['data']['fileSize'] == 12, str((st, d))[:200]); fa = d['data']; furl = fa['url']
ok('address points to the core delivery', furl == f"/api/files/{fa['id']}/Plan.txt", furl)
st, h, body = download(o, furl); ok('owner can download', st == 200 and body == b'Hallo Anhang', str(st))
st, h, body = download(rd, furl); ok('reader can download (page right)', st == 200 and body == b'Hallo Anhang', str(st))
st, h, body = download(out, furl); ok('outsiders cannot download (403/404)', st in (403, 404), str(st))
st, h, body = download(S(), furl); ok('not without sign-in (401)', st == 401, str(st))
st, d = o.post(F, {'pageId': pid, 'rowId': rf}); ok('list of files', st == 200 and [x['id'] for x in d['data']['items']] == [fa['id']] and d['data']['items'][0]['creator']['name'], str(d)[:200])
ok('file is in storage', on_disk(q(f"select file_path from attachments where id='{fa['id']}'")))
ok('file belongs to the database page', q(f"select page_id from attachments where id='{fa['id']}'") == pid)
st, d = upload(o, pid, rf, 'Seite.html', b'<script>alert(1)</script>', 'text/html'); ok('upload HTML file', st == 200, str(d)[:120]); fh = d['data']
st, h, body = download(o, fh['url']); ok('HTML is delivered as a download, not displayed', 'attachment' in h.get('content-disposition', ''), str(h))
ok('delivery with CSP', 'default-src' in h.get('content-security-policy', ''))
st, d = upload(o, pid, rf, '../../evil\\name?.txt', b'x'); ok('dangerous file name is cleaned', st == 200 and '/' not in d['data']['fileName'] and '\\' not in d['data']['fileName'] and '..' not in d['data']['fileName'].replace('...', ''), str(d)[:200]); fe = d['data']
# rights and inputs
st, d = upload(rd, pid, rf, 'Reader.txt', b'x'); ok('reader may not upload (403)', st == 403, str((st, d))[:100])
st, d = upload(out, pid, rf, 'Fremd.txt', b'x'); ok('outsiders may not upload (403/404)', st in (403, 404), str(st))
st, d = upload(S(), pid, rf, 'Anonym.txt', b'x'); ok('no upload without sign-in (401)', st == 401, str(st))
st, d = upload(o, pid, ZERO, 'x.txt', b'x'); ok('unknown card (404)', st == 404, str((st, d))[:100])
st, d = upload(o, 'abc', rf, 'x.txt', b'x'); ok('invalid page ID (400)', st == 400)
st, d = upload(o, '', rf, 'x.txt', b'x'); ok('missing page ID (400)', st == 400, str((st, d))[:100])
st, d = upload(o, other, rf, 'x.txt', b'x'); ok('card of another database (404)', st == 404, str((st, d))[:100])
before = int(q("select count(*) from attachments"))
st, d = upload(o, pid, rf, 'Gross.bin', b'\0' * (51 * 1024 * 1024), 'application/octet-stream'); ok('file too large (over 50 MB) rejected (413)', st == 413, str((st, d))[:100])
ok('oversized file leaves nothing behind', int(q("select count(*) from attachments")) == before)
st, d = rd.post(F, {'pageId': pid, 'rowId': rf}); ok('reader may read the list', st == 200 and len(d['data']['items']) == 3)
st, d = out.post(F, {'pageId': pid, 'rowId': rf}); ok('outsiders may not read the list', st in (403, 404))
# delete
st, d = rd.post(F + '/delete', {'pageId': pid, 'attachmentId': fa['id']}); ok('reader may not delete (403)', st == 403, str((st, d))[:100])
st, d = out.post(F + '/delete', {'pageId': pid, 'attachmentId': fa['id']}); ok('outsiders may not delete (403/404)', st in (403, 404))
st, d = o.post(F + '/delete', {'pageId': other, 'attachmentId': fa['id']}); ok('file not reachable via the wrong database (404)', st == 404)
st, d = upload(ed, pid, rf, 'From-editor.txt', b'ed'); ok('editor may upload', st == 200); fed = d['data']
path_ed = q(f"select file_path from attachments where id='{fed['id']}'")
st, d = ed.post(F + '/delete', {'pageId': pid, 'attachmentId': fed['id']}); ok('delete own file', st == 200)
ok('file is gone from storage and database', not on_disk(path_ed) and int(q(f"select count(*) from attachments where id='{fed['id']}'")) == 0)
st, d = ed.post(F + '/delete', {'pageId': pid, 'attachmentId': fed['id']}); ok('again: 404', st == 404)
st, d = upload(ed, pid, rf, 'Zweite.txt', b'ed2'); f2 = d['data']
st, d = o.post(F + '/delete', {'pageId': pid, 'attachmentId': f2['id']}); ok('owner (edit right) may delete someone else\'s file', st == 200)
# overview, API key
st, d = o.post('bases/cards/summary', {'pageId': pid}); ok('overview counts files', d['data']['items'][rf]['files'] == 3, str(d['data']['items'].get(rf)))
st, d = o.post('api-keys/create', {'name': 'cd-read3', 'access': 'read', 'expiresAt': exp}); rkey = d['data']['token']; rkid = d['data']['apiKey']['id']
k = S(rkey); st, d = k.post(F, {'pageId': pid, 'rowId': rf}); ok('read-only API key may read the file list', st == 200)
st, d = upload(k, pid, rf, 'Key.txt', b'x'); ok('API key may not upload', st in (401, 403), str(st))
st, d = k.post(F + '/delete', {'pageId': pid, 'attachmentId': fa['id']}); ok('API key may not delete', st in (401, 403), str(st))
o.post('api-keys/revoke', {'apiKeyId': rkid})
# audit without file names
rows = q("select metadata::text from audit where event in ('base.file_added','base.file_removed')")
ok('audit: files logged, without names', len(rows.splitlines()) >= 5 and 'Plan' not in rows and 'html' not in rows.lower().replace('.html', 'x') and 'Bearbeiter' not in rows, rows[:300])
# limit per card
time.sleep(61)  # Drosselung der Uploads (60 pro Minute) zuruecksetzen
st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': {name_id: 'Karte Menge'}}); rm = d['data']['id']
for i in range(50): st, d = upload(o, pid, rm, f'f{i}.txt', b'x')
ok('50 files per card', st == 200 and int(q(f"select count(*) from libredoc_base_row_attachments where row_id='{rm}'")) == 50)
st, d = upload(o, pid, rm, 'f51.txt', b'x'); ok('51st file rejected (400)', st == 400, str((st, d))[:100])
# deleting a row clears its files
paths = [p for p in q(f"select a.file_path from attachments a join libredoc_base_row_attachments l on l.attachment_id=a.id where l.row_id in ('{rf}','{rm}')").splitlines()]
ok('before deleting: files in storage', len(paths) == 53 and all(on_disk(p) for p in paths[:3]), str(len(paths)))
st, d = o.post('bases/rows/delete', {'pageId': pid, 'rowIds': [rf, rm]}); ok('delete cards with files', st == 200)
time.sleep(2)  # memory is cleaned up in the background
ok('files are gone from the database', int(q(f"select count(*) from attachments where file_path in ({','.join(repr(p) for p in paths)})")) == 0)
ok('files are gone from storage', not any(on_disk(p) for p in paths))
ok('Zuordnungen sind weg', int(q(f"select count(*) from libredoc_base_row_attachments where row_id in ('{rf}','{rm}')")) == 0)

# throttling: creating comments (120 per minute and person); editing and reading stay unthrottled
time.sleep(61)
st, d = o.post('bases/rows/create', {'pageId': pid, 'cells': {name_id: 'Karte Flut'}}); rfl = d['data']['id']
codes = [o.post(C + '/create', {'pageId': pid, 'rowId': rfl, 'content': f'k{i}'})[0] for i in range(130)]
ok('comment creation is throttled (429 after 120)', codes[:120] == [200] * 120 and 429 in codes[120:], str(codes[115:]))
st, d = o.post(C, {'pageId': pid, 'rowId': rfl}); ok('reading stays unthrottled', st == 200 and len(d['data']['items']) == 120, str(st))
st, d = o.post(C + '/update', {'pageId': pid, 'commentId': d['data']['items'][0]['id'], 'content': 'changed'}); ok('editing stays unthrottled', st == 200, str(st))

print('ALL OK')
q("delete from spaces where slug='cardtest'"); q("delete from users where email in ('rd@ca.test','ed@ca.test','out@ca.test')")
