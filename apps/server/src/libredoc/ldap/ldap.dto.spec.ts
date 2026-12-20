import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { GroupSettingsDto } from './ldap.dto';
import { CreateSsoProviderDto } from '../sso/sso.dto';
import { CreateLdapProviderDto } from './ldap.dto';

const errors = async (groups: Record<string, unknown>) =>
  (await validate(plainToInstance(GroupSettingsDto, groups))).flatMap((e) => Object.values(e.constraints ?? {}));

describe('GroupSettingsDto: Gruppenfilter', () => {
  it('ein leerer oder fehlender Filter ist erlaubt (Standardfilter bzw. SSO ohne Filter)', async () => {
    expect(await errors({ filter: '' })).toEqual([]);
    expect(await errors({ filter: '   ' })).toEqual([]);
    expect(await errors({})).toEqual([]);
  });
  it('ein gesetzter Filter braucht {{dn}} oder {{username}}', async () => {
    expect(await errors({ filter: '(member={{dn}})' })).toEqual([]);
    expect(await errors({ filter: '(memberUid={{username}})' })).toEqual([]);
    expect(await errors({ filter: '(objectClass=group)' })).toEqual(['The group filter must contain {{dn}} or {{username}}']);
  });
  it('ein Anbieter mit leeren Gruppeneinstellungen (so sendet es das SSO-Formular) ist gültig', async () => {
    const dto = plainToInstance(CreateSsoProviderDto, {
      name: 'Example SSO', issuer: 'https://sso.example.org', clientId: 'libredoc', clientSecret: 'geheim-geheim-geheim', groupClaim: 'groups',
      groups: { sync: false, baseDn: '', filter: '', nameAttribute: 'cn', createGroups: false, prefix: '', mappings: [], defaultGroupIds: [], requiredGroup: '' },
    });
    const errs = await validate(dto);
    expect(errs.flatMap((e) => [e.property, ...(e.children ?? []).map((c) => c.property)])).toEqual([]);
  });
});

describe('CreateLdapProviderDto: Formular wie im Client', () => {
  const form = {
    name: 'Firmenverzeichnis', url: 'ldaps://ldap.example.org:636', bindDn: 'cn=svc,dc=example,dc=org', baseDn: 'ou=people,dc=example,dc=org',
    userSearchFilter: '(|(uid={{username}})(mail={{username}}))', usernameAttribute: 'uid', emailAttribute: 'mail', nameAttribute: 'cn',
    startTls: false, caCert: '', allowSignup: false, bindPassword: 'geheim',
    groups: {
      sync: true, baseDn: '', filter: '(|(member={{dn}})(uniqueMember={{dn}})(memberUid={{username}}))', nameAttribute: 'cn',
      createGroups: false, prefix: '', mappings: [], defaultGroupIds: [], requiredGroup: '',
    },
  };
  const bad = async (over: Record<string, unknown>) =>
    (await validate(plainToInstance(CreateLdapProviderDto, { ...form, ...over }))).map((e) => e.property);

  it('das Standardformular (mit Gruppenabgleich) ist gültig, auch das Active-Directory-Beispiel', async () => {
    expect(await bad({})).toEqual([]);
    expect(await bad({ userSearchFilter: '(sAMAccountName={{username}})', usernameAttribute: 'sAMAccountName' })).toEqual([]);
    expect(await bad({ groups: { ...form.groups, filter: '(&(objectClass=group)(member:1.2.840.113556.1.4.1941:={{dn}}))' } })).toEqual([]);
  });
  it('ein leerer Gruppenfilter bei LDAP ist ebenfalls gültig (Standardfilter)', async () => {
    expect(await bad({ groups: { ...form.groups, filter: '' } })).toEqual([]);
  });
  it('echte Fehler werden weiter gemeldet', async () => {
    expect(await bad({ url: 'http://falsch' })).toContain('url');
    expect(await bad({ userSearchFilter: '(uid=fest)' })).toContain('userSearchFilter');
    expect(await bad({ groups: { ...form.groups, filter: '(cn=x)' } })).toContain('groups');
  });
});

