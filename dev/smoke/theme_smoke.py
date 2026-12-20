#!/usr/bin/env python3
"""Rauchtest fuer Farbschemata (B17): Speichern von Schema und Akzentfarbe, Whitelist, Injection-Schutz."""
import json, sys, time, subprocess, urllib.request, urllib.error, http.cookiejar
B = 'http://localhost:3000/api/'
class S:
    def __init__(s): s.cj = http.cookiejar.CookieJar(); s.o = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.cj))
    def post(s, p, b=None):
        r = urllib.request.Request(B + p, data=json.dumps(b or {}).encode(), headers={'content-type': 'application/json'})
        try: x = s.o.open(r); return x.status, json.loads(x.read() or b'null')
        except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b'null')
def ok(n, c, x=''):
    print(('OK   ' if c else 'FAIL ') + n, '' if c else x)
    if not c: sys.exit(1)
subprocess.run('docker compose -f dev/docker-compose.libredoc.yml exec -T redis redis-cli flushall', shell=True, capture_output=True); time.sleep(1)
o = S(); st, d = o.post('auth/login', {'email': 'admin@example.org', 'password': 'Testpasswort-123!'}); ok('Anmeldung', st == 200)
prefs = lambda: o.post('users/me')[1]['data']['user']['settings']['preferences']
for tid in ['ocean', 'forest', 'lavender', 'sunset', 'cherry', 'sepia', 'nord', 'midnight', 'graphite', 'standard']:
    st, d = o.post('users/update', {'libredocTheme': tid}); ok(f'Schema {tid} gespeichert', st == 200 and prefs().get('libredocTheme') == tid, str((st, d))[:150])
for bad in ['gibt-es-nicht', 'ocean; drop table users', '', 'OCEAN']:
    st, d = o.post('users/update', {'libredocTheme': bad}); ok(f'Ungueltiges Schema {bad!r} abgelehnt (400)', st == 400, str((st, d))[:120])
ok('Schema blieb unveraendert', prefs().get('libredocTheme') == 'standard')
st, d = o.post('users/update', {'libredocAccent': '#C0FFEE'}); ok('Akzentfarbe gespeichert (klein geschrieben)', st == 200 and prefs().get('libredocAccent') == '#c0ffee', str((st, d))[:150])
for bad in ['red', '#fff', '#12345g', 'url(javascript:x)', '#c0ffee; background:url(x)', '#c0ffee\n', "#c0ffee'--"]:
    st, d = o.post('users/update', {'libredocAccent': bad}); ok(f'Ungueltige Akzentfarbe {bad!r} abgelehnt (400)', st == 400, str((st, d))[:120])
ok('Akzentfarbe blieb unveraendert', prefs().get('libredocAccent') == '#c0ffee')
st, d = o.post('users/update', {'libredocAccent': ''}); ok('Akzentfarbe zuruecksetzen', st == 200 and prefs().get('libredocAccent') == '')
# andere Einstellungen bleiben erhalten
st, d = o.post('users/update', {'fullPageWidth': True}); st2 = prefs(); ok('Andere Einstellungen unberuehrt', st2.get('fullPageWidth') is True and st2.get('libredocTheme') == 'standard', str(st2))
o.post('users/update', {'fullPageWidth': False})
print('ALLES OK')
