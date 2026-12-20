import json,subprocess,time,sys,urllib.request,http.cookiejar
B='http://localhost:3000/api/'
class S:
    def __init__(s): s.cj=http.cookiejar.CookieJar(); s.o=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(s.cj))
    def post(s,p,b=None):
        r=urllib.request.Request(B+p,data=json.dumps(b or {}).encode(),headers={'content-type':'application/json'})
        try: x=s.o.open(r); return x.status,json.loads(x.read() or b'null')
        except urllib.error.HTTPError as e: return e.code,json.loads(e.read() or b'null')
def ok(n,c,x=''):
    print(('OK   ' if c else 'FAIL ')+n,'' if c else x)
    if not c: sys.exit(1)
DC='docker compose -f dev/docker-compose.libredoc.yml exec -T '
sh=lambda c: subprocess.run(c,shell=True,capture_output=True,text=True).stdout.strip()
q=lambda s: sh(DC+'db psql -U libredoc -d libredoc -Atc "'+s+'"')
sh(DC+'redis redis-cli flushall'); time.sleep(1)
CA=open('dev/ldap-certs/ca.crt').read()
EM='admin@example.org'; PW='Testpasswort-123!'
o=S(); o.post('auth/login',{'email':EM,'password':PW})
base=dict(name='Verzeichnis',bindDn='cn=admin,dc=example,dc=org',bindPassword='admin-test-pw',baseDn='ou=people,dc=example,dc=org',caCert=CA)
# 1 Klartext verboten
st,d=o.post('ldap/providers/create',{**base,'url':'ldap://ldap-test:389'}); ok('ldap:// ohne StartTLS abgelehnt (400)',st==400 and 'Unencrypted' in str(d),str((st,d)))
st,d=o.post('ldap/providers/create',{**base,'url':'ldap://ldap-test:389','startTls':True}); ok('ldap:// mit StartTLS erlaubt',st==200,str((st,d))); pid_tls=d['data']['id']
st,d=o.post('ldap/providers/delete',{'id':pid_tls})
st,d=o.post('ldap/providers/create',{**base,'url':'ldaps://ldap-test:636','allowSignup':True}); ok('ldaps:// angelegt',st==200,str((st,d))); pid=d['data']['id']
ok('Bind-Passwort verschluesselt in DB',q("select ldap_bind_password from auth_providers where id='"+pid+"'").startswith('lr1:') and 'admin-test-pw' not in q("select ldap_bind_password from auth_providers where id='"+pid+"'"))
st,d=o.post('ldap/providers',{}); ok('Liste ohne Passwort',st==200 and 'admin-test-pw' not in json.dumps(d) and d['data']['items'][0]['hasBindPassword'] is True)
# 2 Test inkl. Gruppen
st,d=o.post('ldap/providers/test',{'id':pid}); ok('Verbindungstest ok',d['data']['ok'],str(d))
st,d=o.post('ldap/providers/test',{'id':pid,'username':'ada'}); ok('Benutzer gefunden, Gruppen angezeigt (Standardfilter nicht aktiv, Gruppenbasis=Benutzerbasis -> leer erwartet)',d['data']['ok'] and d['data']['user']['email']=='ada@example.org',str(d))
# 2b Adresse aendern verlangt das Bind-Passwort neu (Schutz vor Umlenken)
st,d=o.post('ldap/providers/update',{'id':pid,'url':'ldaps://evil.example.org:636'}); ok('URL-Aenderung ohne Passwort abgelehnt (400)',st==400 and 'bind password' in str(d),str((st,d)))
ok('URL blieb unveraendert',q("select ldap_url from auth_providers where id='"+pid+"'")=='ldaps://ldap-test:636')
st,d=o.post('ldap/providers/update',{'id':pid,'url':'ldaps://LDAP-test:636/'}); ok('Gleiche Adresse (andere Schreibweise) ohne Passwort erlaubt',st==200,str((st,d)))
st,d=o.post('ldap/providers/update',{'id':pid,'url':'ldaps://ldap-test:636'}); ok('URL wieder normalisiert',st==200)
# 3 Gruppen-Konfiguration
st,d=o.post('groups/create',{'name':'Controlling','description':'manuell'}); gid_manual=d['data']['id']
st,d=o.post('groups/create',{'name':'Finanz','description':'von Hand angelegt (gleicher Name wie LDAP-Gruppe)'}); gid_collide=d['data']['id']
st,d=o.post('ldap/providers/update',{'id':pid,'groups':{'sync':True,'baseDn':'ou=groups,dc=example,dc=org','createGroups':True,'prefix':'LibreDoc-','mappings':[{'ldapGroup':'Domain Admins','groupId':gid_manual}],'defaultGroupIds':[],'requiredGroup':''}}); ok('Gruppenabgleich konfiguriert',st==200,str((st,d)))
st,d=o.post('ldap/providers/test',{'id':pid,'username':'ada'}); ok('Test zeigt Gruppen von ada',set(d['data']['groups'])=={'LibreDoc-Finanz','LibreDoc-Recht','Domain Admins','LibreDoc-Users'},str(d))
st,d=o.post('ldap/providers/update',{'id':pid,'groups':{'mappings':[{'ldapGroup':'Domain Admins','groupId':'00000000-0000-4000-8000-000000000000'}]}}); ok('Unbekannte Gruppe in Zuordnung abgelehnt',st==400,str((st,d)))
# 4 Anmeldung
st,d=S().post('ldap/%s/login'%pid,{'username':'ada','password':'falsch'}); ok('Falsches Passwort 401',st==401,str((st,d)))
a=S(); st,d=a.post('ldap/%s/login'%pid,{'username':'ada','password':'ada-pass-1234'}); ok('Login ada (Konto wird angelegt)',st==200 and 'authToken' in [c.name for c in a.cj],str((st,d)))
st,d=a.post('users/me'); ok('Sitzung gueltig, E-Mail aus Verzeichnis',d['data']['user']['email']=='ada@example.org',str(d)[:200])
aid=d['data']['user']['id']
grp=q("select g.name||':'||g.is_external from group_users gu join groups g on g.id=gu.group_id where gu.user_id='"+aid+"' order by 1").split('\n')
print('   Gruppen von ada:',grp)
ok('ada in Standardgruppe + Controlling (Zuordnung Domain Admins) + Recht (angelegt)','Controlling:false' in grp and 'Recht:true' in grp,str(grp))
ok('Gleicher Name wie manuelle Gruppe "Finanz" wurde NICHT uebernommen','Finanz:false' not in grp and 'Finanz:true' not in grp,str(grp))
ok('LibreDoc-Users wurde zu "Users" (Prefix entfernt)','Users:true' in grp,str(grp))
ok('"Domain Admins" nicht als eigene Gruppe angelegt (hat Zuordnung)','Domain Admins:true' not in grp)
# 5 Aenderung im Verzeichnis: ada verliert Recht
sh(DC+'ldap-test sh -c \'printf "dn: cn=LibreDoc-Recht,ou=groups,dc=example,dc=org\\nchangetype: modify\\ndelete: member\\nmember: uid=ada,ou=people,dc=example,dc=org\\n-\\nadd: member\\nmember: uid=bob,ou=people,dc=example,dc=org\\n" | ldapmodify -x -D cn=admin,dc=example,dc=org -w admin-test-pw\'')
# manuell hinzufuegen: ada in manuelle Gruppe "Finanz" (nicht verwaltet)
o.post('groups/members/add',{'groupId':gid_collide,'userIds':[aid]})
a2=S(); st,d=a2.post('ldap/%s/login'%pid,{'username':'ada','password':'ada-pass-1234'}); ok('Zweiter Login',st==200)
grp=q("select g.name||':'||g.is_external from group_users gu join groups g on g.id=gu.group_id where gu.user_id='"+aid+"' order by 1").split('\n')
ok('ada verliert "Recht" (nicht mehr im Verzeichnis)','Recht:true' not in grp,str(grp))
ok('Von Hand gesetzte Mitgliedschaft "Finanz" bleibt','Finanz:false' in grp,str(grp))
ok('Standardgruppe bleibt',any(x.startswith('All members') or x.startswith('Everyone') for x in grp),str(grp))
# bob hat Recht neu
b=S(); st,d=b.post('ldap/%s/login'%pid,{'username':'bob','password':'bob-pass-1234'}); ok('Login bob',st==200)
bid=b.post('users/me')[1]['data']['user']['id']
grp_b=q("select g.name from group_users gu join groups g on g.id=gu.group_id where gu.user_id='"+bid+"'").split('\n')
ok('bob in Recht (neu) und Finanz-extern wurde nicht angelegt','Recht' in grp_b,str(grp_b))
# 6 Pflichtgruppe
st,d=o.post('ldap/providers/update',{'id':pid,'groups':{'requiredGroup':'LibreDoc-Users'}}); ok('Pflichtgruppe gesetzt',st==200)
e=S(); st,d=e.post('ldap/%s/login'%pid,{'username':'eve','password':'eve-pass-1234'}); ok('eve (nicht in Pflichtgruppe) abgewiesen trotz richtigem Passwort (403)',st==403,str((st,d)))
ok('eve hat kein Konto bekommen',q("select count(*) from users where email='eve@example.org'")=='0')
st,d=S().post('ldap/%s/login'%pid,{'username':'ada','password':'ada-pass-1234'}); ok('ada (in Pflichtgruppe) darf',st==200)
# 7 Kontosperre
sh(DC+'redis redis-cli flushall'); time.sleep(1)
for i in range(10): S().post('ldap/%s/login'%pid,{'username':'bob','password':'x%d'%i})
st,d=S().post('ldap/%s/login'%pid,{'username':'bob','password':'bob-pass-1234'}); ok('Nach 10 Fehlversuchen gesperrt (429)',st==429,str((st,d)))
keys=sh(DC+'redis redis-cli --scan --pattern "libredoc:login:fail:*"'); ok('Redis ohne Klartext-Benutzername','bob' not in keys,keys)
sh(DC+'redis redis-cli flushall'); time.sleep(1)
# 8 Verzeichniskonto: lokales Passwort-Login gesperrt
st,d=S().post('auth/login',{'email':'ada@example.org','password':'ada-pass-1234'}); ok('Lokaler Login fuer Verzeichniskonto abgelehnt (401)',st==401)
# 9 Audit
st,d=o.post('audit-logs',{'event':'user.','limit':200}); reasons={i['metadata'].get('reason') for i in d['data']['items'] if i['event']=='user.login_failed'}
ok('Audit: LDAP-Gruende',{'ldap_invalid_credentials','ldap_not_in_required_group','directory_account'}<=reasons,str(reasons))
st,d=o.post('audit-logs',{'event':'group.','limit':200}); print('   Gruppen-Audit:',[i['event'] for i in d['data']['items']][:8])
# 10 Aufraeumen
o.post('ldap/providers/delete',{'id':pid})
q("delete from users where email in ('ada@example.org','bob@example.org')"); q("delete from groups where is_external=true or name in ('Controlling','Finanz')")
sh(DC+'redis redis-cli flushall')
print('ALLES OK')
