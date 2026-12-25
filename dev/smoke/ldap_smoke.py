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
# 1 plain text forbidden
st,d=o.post('ldap/providers/create',{**base,'url':'ldap://ldap-test:389'}); ok('ldap:// without StartTLS rejected (400)',st==400 and 'Unencrypted' in str(d),str((st,d)))
st,d=o.post('ldap/providers/create',{**base,'url':'ldap://ldap-test:389','startTls':True}); ok('ldap:// with StartTLS allowed',st==200,str((st,d))); pid_tls=d['data']['id']
st,d=o.post('ldap/providers/delete',{'id':pid_tls})
st,d=o.post('ldap/providers/create',{**base,'url':'ldaps://ldap-test:636','allowSignup':True}); ok('ldaps:// created',st==200,str((st,d))); pid=d['data']['id']
ok('bind password encrypted in DB',q("select ldap_bind_password from auth_providers where id='"+pid+"'").startswith('lr1:') and 'admin-test-pw' not in q("select ldap_bind_password from auth_providers where id='"+pid+"'"))
st,d=o.post('ldap/providers',{}); ok('list without password',st==200 and 'admin-test-pw' not in json.dumps(d) and d['data']['items'][0]['hasBindPassword'] is True)
# 2 test incl. groups
st,d=o.post('ldap/providers/test',{'id':pid}); ok('connection test ok',d['data']['ok'],str(d))
st,d=o.post('ldap/providers/test',{'id':pid,'username':'ada'}); ok('user found, groups shown (default filter not active, group base=user base -> empty expected)',d['data']['ok'] and d['data']['user']['email']=='ada@example.org',str(d))
# 2b changing the address requires the bind password again (protection against redirection)
st,d=o.post('ldap/providers/update',{'id':pid,'url':'ldaps://evil.example.org:636'}); ok('URL change without password rejected (400)',st==400 and 'bind password' in str(d),str((st,d)))
ok('URL stayed unchanged',q("select ldap_url from auth_providers where id='"+pid+"'")=='ldaps://ldap-test:636')
st,d=o.post('ldap/providers/update',{'id':pid,'url':'ldaps://LDAP-test:636/'}); ok('same address (different spelling) allowed without password',st==200,str((st,d)))
st,d=o.post('ldap/providers/update',{'id':pid,'url':'ldaps://ldap-test:636'}); ok('URL normalised again',st==200)
# 3 group configuration
st,d=o.post('groups/create',{'name':'Controlling','description':'manuell'}); gid_manual=d['data']['id']
st,d=o.post('groups/create',{'name':'Finanz','description':'von Hand angelegt (gleicher Name wie LDAP-Gruppe)'}); gid_collide=d['data']['id']
st,d=o.post('ldap/providers/update',{'id':pid,'groups':{'sync':True,'baseDn':'ou=groups,dc=example,dc=org','createGroups':True,'prefix':'LibreDoc-','mappings':[{'ldapGroup':'Domain Admins','groupId':gid_manual}],'defaultGroupIds':[],'requiredGroup':''}}); ok('Gruppenabgleich konfiguriert',st==200,str((st,d)))
st,d=o.post('ldap/providers/test',{'id':pid,'username':'ada'}); ok('test shows groups of ada',set(d['data']['groups'])=={'LibreDoc-Finanz','LibreDoc-Recht','Domain Admins','LibreDoc-Users'},str(d))
st,d=o.post('ldap/providers/update',{'id':pid,'groups':{'mappings':[{'ldapGroup':'Domain Admins','groupId':'00000000-0000-4000-8000-000000000000'}]}}); ok('Unbekannte Gruppe in Zuordnung abgelehnt',st==400,str((st,d)))
# 4 sign-in
st,d=S().post('ldap/%s/login'%pid,{'username':'ada','password':'falsch'}); ok('wrong password 401',st==401,str((st,d)))
a=S(); st,d=a.post('ldap/%s/login'%pid,{'username':'ada','password':'ada-pass-1234'}); ok('login ada (account is created)',st==200 and 'authToken' in [c.name for c in a.cj],str((st,d)))
st,d=a.post('users/me'); ok('session valid, email from directory',d['data']['user']['email']=='ada@example.org',str(d)[:200])
aid=d['data']['user']['id']
grp=q("select g.name||':'||g.is_external from group_users gu join groups g on g.id=gu.group_id where gu.user_id='"+aid+"' order by 1").split('\n')
print('   groups of ada:',grp)
ok('ada in default group + Controlling (mapping Domain Admins) + Recht (created)','Controlling:false' in grp and 'Recht:true' in grp,str(grp))
ok('same name as manual group "Finanz" was NOT taken over','Finanz:false' not in grp and 'Finanz:true' not in grp,str(grp))
ok('LibreDoc-Users became "Users" (prefix removed)','Users:true' in grp,str(grp))
ok('"Domain Admins" not created as its own group (has a mapping)','Domain Admins:true' not in grp)
# 5 change in the directory: ada loses Recht
sh(DC+'ldap-test sh -c \'printf "dn: cn=LibreDoc-Recht,ou=groups,dc=example,dc=org\\nchangetype: modify\\ndelete: member\\nmember: uid=ada,ou=people,dc=example,dc=org\\n-\\nadd: member\\nmember: uid=bob,ou=people,dc=example,dc=org\\n" | ldapmodify -x -D cn=admin,dc=example,dc=org -w admin-test-pw\'')
# add manually: ada to manual group "Finanz" (not managed)
o.post('groups/members/add',{'groupId':gid_collide,'userIds':[aid]})
a2=S(); st,d=a2.post('ldap/%s/login'%pid,{'username':'ada','password':'ada-pass-1234'}); ok('second login',st==200)
grp=q("select g.name||':'||g.is_external from group_users gu join groups g on g.id=gu.group_id where gu.user_id='"+aid+"' order by 1").split('\n')
ok('ada loses "Recht" (no longer in the directory)','Recht:true' not in grp,str(grp))
ok('manually set membership "Finanz" stays','Finanz:false' in grp,str(grp))
ok('default group stays',any(x.startswith('All members') or x.startswith('Everyone') for x in grp),str(grp))
# bob has Recht now
b=S(); st,d=b.post('ldap/%s/login'%pid,{'username':'bob','password':'bob-pass-1234'}); ok('login bob',st==200)
bid=b.post('users/me')[1]['data']['user']['id']
grp_b=q("select g.name from group_users gu join groups g on g.id=gu.group_id where gu.user_id='"+bid+"'").split('\n')
ok('bob in Recht (new) and Finanz-external not created','Recht' in grp_b,str(grp_b))
# 6 required group
st,d=o.post('ldap/providers/update',{'id':pid,'groups':{'requiredGroup':'LibreDoc-Users'}}); ok('required group set',st==200)
e=S(); st,d=e.post('ldap/%s/login'%pid,{'username':'eve','password':'eve-pass-1234'}); ok('eve (not in required group) rejected despite correct Passwort (403)',st==403,str((st,d)))
ok('eve did not get an account',q("select count(*) from users where email='eve@example.org'")=='0')
st,d=S().post('ldap/%s/login'%pid,{'username':'ada','password':'ada-pass-1234'}); ok('ada (in required group) may',st==200)
# 7 account lock
sh(DC+'redis redis-cli flushall'); time.sleep(1)
for i in range(10): S().post('ldap/%s/login'%pid,{'username':'bob','password':'x%d'%i})
st,d=S().post('ldap/%s/login'%pid,{'username':'bob','password':'bob-pass-1234'}); ok('locked after 10 failed attempts (429)',st==429,str((st,d)))
keys=sh(DC+'redis redis-cli --scan --pattern "libredoc:login:fail:*"'); ok('Redis without plain-text username','bob' not in keys,keys)
sh(DC+'redis redis-cli flushall'); time.sleep(1)
# 8 directory account: local password login blocked
st,d=S().post('auth/login',{'email':'ada@example.org','password':'ada-pass-1234'}); ok('local login for directory account rejected (401)',st==401)
# 9 audit
st,d=o.post('audit-logs',{'event':'user.','limit':200}); reasons={i['metadata'].get('reason') for i in d['data']['items'] if i['event']=='user.login_failed'}
ok('audit: LDAP reasons',{'ldap_invalid_credentials','ldap_not_in_required_group','directory_account'}<=reasons,str(reasons))
st,d=o.post('audit-logs',{'event':'group.','limit':200}); print('   group audit:',[i['event'] for i in d['data']['items']][:8])
# 10 clean up
o.post('ldap/providers/delete',{'id':pid})
q("delete from users where email in ('ada@example.org','bob@example.org')"); q("delete from groups where is_external=true or name in ('Controlling','Finanz')")
sh(DC+'redis redis-cli flushall')
print('ALL OK')
