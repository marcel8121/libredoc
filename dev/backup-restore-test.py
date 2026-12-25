#!/usr/bin/env python3
"""End-to-end backup/restore test with scripts/backup.sh and scripts/restore.sh in a throwaway stack.

Flow: start the stack, create account, content, attachment and database table -> back up -> DESTROY the stack with its volumes -> start an empty stack
-> restore -> check that everything is back unchanged (including the existing sign-in). Negative tests: a modified backup is rejected,
an encrypted backup with the wrong passphrase is rejected, both without changing anything.

Run:  LIBREDOC_TEST_IMAGE=libredoc:dev dev/backup-restore-test.py       (image is tagged as ghcr.io/marcel8121/libredoc:brtest)
Takes about 3 minutes. Needs Docker, no other packages.
"""
import hashlib, http.cookiejar, json, os, shutil, subprocess, sys, tempfile, time, urllib.error, urllib.request, uuid

IMAGE = os.environ.get('LIBREDOC_TEST_IMAGE', 'libredoc:dev')
PORT = os.environ.get('LIBREDOC_TEST_PORT', '3998')
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
B = f'http://127.0.0.1:{PORT}/api/'
PW = 'Testpasswort-123!'

def ok(name, cond, extra=''):
    print(('OK   ' if cond else 'FAIL ') + name, '' if cond else extra)
    if not cond:
        cleanup(); sys.exit(1)

work = tempfile.mkdtemp(prefix='lbbr.', dir='/tmp')
dep = work
shutil.copytree(os.path.join(REPO, 'scripts'), os.path.join(dep, 'scripts'), ignore=shutil.ignore_patterns('backups'))
shutil.copy(os.path.join(REPO, 'docker-compose.example.yml'), os.path.join(dep, 'docker-compose.yml'))
env = dict(os.environ, COMPOSE_PROJECT_NAME='lbbr' + uuid.uuid4().hex[:6])
secret = uuid.uuid4().hex + uuid.uuid4().hex
subprocess.run(['docker', 'tag', IMAGE, 'ghcr.io/marcel8121/libredoc:brtest'], check=True)
open(os.path.join(dep, '.env'), 'w').write(f'APP_URL=http://127.0.0.1:{PORT}\nAPP_SECRET={secret}\nDB_PASSWORD={uuid.uuid4().hex}\nREDIS_PASSWORD={uuid.uuid4().hex}\nLIBREDOC_TAG=brtest\nLIBREDOC_PORT={PORT}\n')
os.chmod(os.path.join(dep, '.env'), 0o600)

def sh(cmd, check=True, **kw):
    r = subprocess.run(cmd, shell=True, cwd=dep, env=env, capture_output=True, text=True, **kw)
    if check and r.returncode != 0:
        print(r.stdout[-1500:], r.stderr[-1500:]); ok(f'command failed: {cmd[:80]}', False)
    return r
def cleanup():
    subprocess.run('docker compose down -v --remove-orphans', shell=True, cwd=dep, env=env, capture_output=True)
    subprocess.run(['docker', 'image', 'rm', 'ghcr.io/marcel8121/libredoc:brtest'], capture_output=True)
    shutil.rmtree(work, ignore_errors=True)

class S:
    def __init__(s): s.cj = http.cookiejar.CookieJar(); s.o = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.cj)); s.raw = b''
    def _do(s, req):
        try: x = s.o.open(req); s.raw = x.read(); return x.status
        except urllib.error.HTTPError as e: s.raw = e.read(); return e.code
    def post(s, p, b=None):
        st = s._do(urllib.request.Request(B + p, data=json.dumps(b if b is not None else {}).encode(), headers={'content-type': 'application/json'}))
        try: return st, json.loads(s.raw or b'null')
        except Exception: return st, s.raw
    def get(s, p): return s._do(urllib.request.Request(f'http://127.0.0.1:{PORT}/' + p)), s.raw
    def upload(s, fields, name, data):
        bd = uuid.uuid4().hex; out = b''
        for k, v in fields.items(): out += f'--{bd}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n'.encode()
        out += f'--{bd}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: application/octet-stream\r\n\r\n'.encode() + data + f'\r\n--{bd}--\r\n'.encode()
        st = s._do(urllib.request.Request(B + 'files/upload', data=out, headers={'content-type': f'multipart/form-data; boundary={bd}'}))
        return st, json.loads(s.raw or b'null')

def wait_health(timeout=240):
    t = time.time()
    while time.time() - t < timeout:
        try:
            if urllib.request.urlopen(B + 'health', timeout=3).status == 200: return True
        except Exception: pass
        time.sleep(3)
    return False

def q(sql):
    return sh(f'docker compose exec -T db psql -U libredoc -d libredoc -Atc "{sql}"').stdout.strip()

import atexit
atexit.register(lambda: os.path.isdir(work) and cleanup())
print('== Start stack and create content ==')
sh('docker compose up -d')
ok('Stack becomes healthy', wait_health())
o = S()
st, d = o.post('auth/setup', {'workspaceName': 'Sicherungstest', 'name': 'Besitzer', 'email': 'owner@br.test', 'password': PW}); ok('Account created (setup)', st == 200, str(d)[:150])
st, d = o.post('auth/login', {'email': 'owner@br.test', 'password': PW}); ok('Sign-in', st == 200)
st, d = o.post('spaces/create', {'name': 'Archiv', 'slug': 'archiv'}); ok('Space', st == 200, str(d)[:120]); sid = d['data']['id']
st, d = o.post('pages/create', {'spaceId': sid, 'title': 'Wichtige Seite'}); ok('Page', st == 200, str(d)[:120]); pid = d['data']['id']
text = 'Dieser Satz muss nach der Wiederherstellung noch da sein: ' + uuid.uuid4().hex
st, d = o.post('pages/update', {'pageId': pid, 'content': text, 'format': 'markdown', 'operation': 'replace'}); ok('Page content', st == 200, str(d)[:160])
blob = os.urandom(300 * 1024); digest = hashlib.sha256(blob).hexdigest()
st, d = o.upload({'pageId': pid}, 'beleg.bin', blob); ok('Attachment uploaded (300 KB)', st == 200, str(d)[:160]); att = d['data'] if 'data' in d else d
att_id = att['id']; att_name = att.get('fileName', 'beleg.bin')
st, raw = o.get(f'api/files/{att_id}/{att_name}'); ok('Attachment retrievable before backup', st == 200 and hashlib.sha256(raw).hexdigest() == digest, str(st))
st, d = o.post('bases/create', {'spaceId': sid, 'title': 'Daten', 'template': 'table'}); bid = d['data']['id']
st, d = o.post('bases/info', {'pageId': bid}); name_id = next(p['id'] for p in d['data']['properties'] if p['isPrimary'])
for i in range(5): o.post('bases/rows/create', {'pageId': bid, 'cells': {name_id: f'Zeile {i}'}})
rows_before = len(o.post('bases/rows', {'pageId': bid})[1]['data']['items'])
before = {'pages': q('select count(*) from pages where deleted_at is null'), 'users': q('select count(*) from users'), 'rows': q('select count(*) from base_rows')}
print('   State:', before, '| rows in base:', rows_before)

print('== Backup ==')
r = sh('./scripts/backup.sh ./backups/plain'); print(r.stdout.strip().splitlines()[-4:])
bk = os.path.join(dep, 'backups', 'plain')
ok('Files present', all(os.path.getsize(os.path.join(bk, f)) > 0 for f in ('db.dump', 'storage.tar.gz', 'MANIFEST', 'SHA256SUMS')), os.listdir(bk))
ok('Mode 600', all(oct(os.stat(os.path.join(bk, f)).st_mode & 0o777) == '0o600' for f in os.listdir(bk)))
ok('Backup contains no APP_SECRET', secret.encode() not in open(os.path.join(bk, 'db.dump'), 'rb').read() and b'APP_SECRET' not in open(os.path.join(bk, 'MANIFEST'), 'rb').read())
ok('Manifest lists pages and users', f"pages={before['pages']}" in open(os.path.join(bk, 'MANIFEST')).read() and f"users={before['users']}" in open(os.path.join(bk, 'MANIFEST')).read())
pf = os.path.join(work, 'pass'); open(pf, 'w').write(uuid.uuid4().hex); os.chmod(pf, 0o600)
r = sh(f'BACKUP_PASSPHRASE_FILE={pf} ./scripts/backup.sh ./backups/enc')
be = os.path.join(dep, 'backups', 'enc')
ok('Encrypted backup: only .enc files, no plaintext', sorted(os.listdir(be)) == ['MANIFEST', 'SHA256SUMS', 'db.dump.enc', 'storage.tar.gz.enc'], os.listdir(be))
ok('Encrypted: content not readable', b'PGDMP' not in open(os.path.join(be, 'db.dump.enc'), 'rb').read(64))

print('== Negative tests (nothing may change) ==')
bad = os.path.join(dep, 'backups', 'bad'); shutil.copytree(bk, bad)
data = bytearray(open(os.path.join(bad, 'db.dump'), 'rb').read()); data[len(data) // 2] ^= 0xFF; open(os.path.join(bad, 'db.dump'), 'wb').write(data)
r = sh('./scripts/restore.sh ./backups/bad --yes', check=False); ok('Modified backup is rejected', r.returncode != 0 and 'checksums' in (r.stdout + r.stderr), (r.stdout + r.stderr)[-300:])
ok('... and the database is unchanged', q('select count(*) from pages where deleted_at is null') == before['pages'])
wp = os.path.join(work, 'wrong'); open(wp, 'w').write('falsch'); os.chmod(wp, 0o600)
r = sh(f'BACKUP_PASSPHRASE_FILE={wp} ./scripts/restore.sh ./backups/enc --yes', check=False); ok('Wrong passphrase is rejected', r.returncode != 0 and 'decryption' in (r.stdout + r.stderr), (r.stdout + r.stderr)[-300:])
ok('... and the database is unchanged (LibreDoc still running)', q('select count(*) from users') == before['users'] and wait_health(30))
r = sh('./scripts/restore.sh ./backups/plain < /dev/null', check=False); ok('Without --yes and without confirmation it aborts', r.returncode != 0 and 'Aborted' in r.stdout, r.stdout[-200:])
ok('... and everything still runs', q('select count(*) from users') == before['users'])
r = sh('./scripts/restore.sh ./gibtesnicht --yes', check=False); ok('Missing folder: error message', r.returncode != 0)

print('== Destroy everything and restore from the backup ==')
sh('docker compose down -v --remove-orphans')
proj = env['COMPOSE_PROJECT_NAME']
ok('Volumes are gone (database, attachments, Redis)', not [v for v in sh('docker volume ls --format "{{.Name}}"').stdout.split() if v.startswith(proj)])
sh('docker compose up -d db redis')
t = time.time()
r = sh('./scripts/restore.sh ./backups/plain --yes', check=False); print('   ', r.stdout.strip().splitlines()[-2:])
ok('Restore succeeded', r.returncode == 0, (r.stdout + r.stderr)[-600:])
print(f'   Duration: {time.time() - t:.0f} s')
ok('Application healthy', wait_health(120))
after = {'pages': q('select count(*) from pages where deleted_at is null'), 'users': q('select count(*) from users'), 'rows': q('select count(*) from base_rows')}
ok('Counts identical (pages, users, base rows)', after == before, f'{before} != {after}')
st, d = o.post('users/me'); ok('Existing session is still valid (same APP_SECRET)', st == 200 and d['data']['user']['email'] == 'owner@br.test', str((st, d))[:150])
n = S(); st, d = n.post('auth/login', {'email': 'owner@br.test', 'password': PW}); ok('New sign-in with the old password', st == 200)
st, d = n.post('pages/info', {'pageId': pid}); ok('Page present', st == 200 and d['data']['title'] == 'Wichtige Seite', str(d)[:120])
ok('Page content unchanged', text in json.dumps(d['data'].get('content', '')), json.dumps(d['data'].get('content', ''))[:200])
st, raw = n.get(f'api/files/{att_id}/{att_name}'); ok('Attachment bit-identical after restore', st == 200 and hashlib.sha256(raw).hexdigest() == digest, f'{st} {len(raw)}')
ok('Base rows restored', len(n.post('bases/rows', {'pageId': bid})[1]['data']['items']) == rows_before)
st, d = n.post('pages/create', {'spaceId': sid, 'title': 'Nach der Wiederherstellung'}); ok('Writing works again', st == 200)

print('== Restore from encrypted backup ==')
r = sh(f'BACKUP_PASSPHRASE_FILE={pf} ./scripts/restore.sh ./backups/enc --yes', check=False); ok('Restore from encrypted backup', r.returncode == 0, (r.stdout + r.stderr)[-500:])
ok('State as at backup time (the page "Nach der Wiederherstellung" is gone again)', q('select count(*) from pages where deleted_at is null') == before['pages'] and wait_health(120))
n = S(); st, d = n.post('auth/login', {'email': 'owner@br.test', 'password': PW}); ok('Sign-in works', st == 200)
st, raw = n.get(f'api/files/{att_id}/{att_name}'); ok('Attachment bit-identical', st == 200 and hashlib.sha256(raw).hexdigest() == digest)

cleanup()
print('ALL OK')
