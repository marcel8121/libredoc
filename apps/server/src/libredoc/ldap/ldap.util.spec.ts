import {
  AD_NESTED_GROUP_FILTER,
  buildGroupFilter,
  buildLdapFilter,
  createdGroupName,
  DEFAULT_GROUP_CONFIG,
  DEFAULT_GROUP_FILTER,
  escapeLdapFilterValue,
  firstValue,
  groupMatches,
  isSecureTransport,
  normaliseLoginName,
  ldapSubject,
  normalizeGroupConfig,
  passesRequiredGroup,
  planGroupTargets,
  planMembership,
} from './ldap.util';

const G1 = '11111111-1111-4111-8111-111111111111';
const G2 = '22222222-2222-4222-8222-222222222222';

describe('ldap filters', () => {
  it('escapes special characters (no filter injection)', () => {
    expect(escapeLdapFilterValue('a*)(uid=*')).toBe('a\\2a\\29\\28uid=\\2a');
    expect(escapeLdapFilterValue('back\\slash')).toBe('back\\5cslash');
    const f = buildLdapFilter('(uid={{username}})', '*)(|(objectClass=*');
    expect(f).toBe('(uid=\\2a\\29\\28|\\28objectClass=\\2a)');
  });

  it('wraps a bare filter in parentheses and uses a default', () => {
    expect(buildLdapFilter('uid={{username}}', 'ada')).toBe('(uid=ada)');
    expect(buildLdapFilter(undefined, 'ada')).toContain('uid=ada');
  });

  it('substitutes {{dn}} and {{username}} escaped in group filters', () => {
    const f = buildGroupFilter(DEFAULT_GROUP_FILTER, 'CN=Doe\\, Jo*,OU=x', 'jdoe');
    expect(f).toContain('member=CN=Doe\\5c, Jo\\2a,OU=x');
    expect(f).toContain('memberUid=jdoe');
    expect(f).not.toContain('{{');
    expect(buildGroupFilter(AD_NESTED_GROUP_FILTER, 'CN=a,DC=b', 'x')).toContain(
      '1.2.840.113556.1.4.1941:=CN=a,DC=b',
    );
  });
});

describe('ldap helpers', () => {
  it('takes the first value of attributes', () => {
    expect(firstValue([' a ', 'b'])).toBe('a');
    expect(firstValue(Buffer.from('x'))).toBe('x');
    expect(firstValue('  ')).toBeNull();
    expect(firstValue(undefined)).toBeNull();
  });

  it('derives a stable subject', () => {
    expect(ldapSubject({ dn: 'CN=A', entryUUID: 'ABC' })).toBe('uuid:abc');
    expect(ldapSubject({ dn: 'CN=A', objectGUID: Buffer.from([1, 2]) })).toBe('guid:0102');
    expect(ldapSubject({ dn: 'CN=A' })).toBe('dn:cn=a');
  });

  it('only accepts encrypted transport', () => {
    expect(isSecureTransport('ldaps://dc:636', false)).toBe(true);
    expect(isSecureTransport('LDAPS://dc', false)).toBe(true);
    expect(isSecureTransport('ldap://dc:389', true)).toBe(true);
    expect(isSecureTransport('ldap://dc:389', false)).toBe(false);
    expect(isSecureTransport('http://dc', true)).toBe(false);
    expect(isSecureTransport('', true)).toBe(false);
  });
});

describe('group config', () => {
  it('normalizes broken values safely', () => {
    const c = normalizeGroupConfig(
      {
        filter: '',
        nameAttribute: 'bad attr!',
        createGroups: 'yes',
        mappings: [
          { ldapGroup: 'A', groupId: G1 },
          { ldapGroup: '', groupId: G1 },
          { ldapGroup: 'B', groupId: 'not-a-uuid' },
          null,
        ],
        defaultGroupIds: [G2, 'x', 5],
      },
      true,
    );
    expect(c.sync).toBe(true);
    expect(c.filter).toBe(DEFAULT_GROUP_FILTER);
    expect(c.nameAttribute).toBe('cn');
    expect(c.createGroups).toBe(false);
    expect(c.mappings).toEqual([{ ldapGroup: 'A', groupId: G1 }]);
    expect(c.defaultGroupIds).toEqual([G2]);
    expect(normalizeGroupConfig(undefined)).toEqual({ ...DEFAULT_GROUP_CONFIG });
  });

  it('matches groups by name or DN, case-insensitive', () => {
    const g = { dn: 'CN=LibreDoc-Finanz,OU=Groups,DC=corp', name: 'LibreDoc-Finanz' };
    expect(groupMatches(g, 'libredoc-finanz')).toBe(true);
    expect(groupMatches(g, 'cn=libredoc-finanz,ou=groups,dc=corp')).toBe(true);
    expect(groupMatches(g, 'Finanz')).toBe(false);
    expect(groupMatches(g, '')).toBe(false);
  });

  it('required group', () => {
    const groups = [{ dn: 'CN=A,DC=x', name: 'A' }];
    expect(passesRequiredGroup({ requiredGroup: '' }, groups)).toBe(true);
    expect(passesRequiredGroup({ requiredGroup: 'a' }, groups)).toBe(true);
    expect(passesRequiredGroup({ requiredGroup: 'B' }, groups)).toBe(false);
    expect(passesRequiredGroup({ requiredGroup: 'B' }, [])).toBe(false);
  });

  it('names created groups (prefix filter and stripping)', () => {
    const cfg = { createGroups: true, prefix: 'LibreDoc-' };
    expect(createdGroupName({ dn: 'x', name: 'LibreDoc-Finanz' }, cfg)).toBe('Finanz');
    expect(createdGroupName({ dn: 'x', name: 'libredoc_Recht' }, { createGroups: true, prefix: 'LibreDoc' })).toBe('Recht');
    expect(createdGroupName({ dn: 'x', name: 'Domain Admins' }, cfg)).toBeNull();
    expect(createdGroupName({ dn: 'x', name: 'Alle' }, { createGroups: true, prefix: '' })).toBe('Alle');
    expect(createdGroupName({ dn: 'x', name: 'A' }, { createGroups: true, prefix: '' })).toBeNull();
    expect(createdGroupName({ dn: 'x', name: 'Alle' }, { createGroups: false, prefix: '' })).toBeNull();
    expect(createdGroupName({ dn: 'x', name: null }, { createGroups: true, prefix: '' })).toBeNull();
  });

  it('plans targets: mapping wins over auto-creation, defaults always included', () => {
    const cfg = normalizeGroupConfig(
      {
        createGroups: true,
        prefix: 'LD-',
        mappings: [{ ldapGroup: 'LD-Recht', groupId: G1 }],
        defaultGroupIds: [G2],
      },
      true,
    );
    const plan = planGroupTargets(cfg, [
      { dn: 'a', name: 'LD-Recht' },
      { dn: 'b', name: 'LD-Finanz' },
      { dn: 'c', name: 'Irgendwas' },
    ]);
    expect([...plan.fixedGroupIds].sort()).toEqual([G1, G2].sort());
    expect(plan.createNames).toEqual(['Finanz']);
  });

  it('only changes managed groups when computing membership', () => {
    const desired = new Set(['a', 'b']);
    const current = new Set(['b', 'c', 'd', 'manual']);
    const managed = new Set(['a', 'b', 'c', 'd']);
    const { add, remove } = planMembership(desired, current, managed);
    expect(add).toEqual(['a']);
    expect(remove.sort()).toEqual(['c', 'd']);
    expect(remove).not.toContain('manual');
  });
});

describe('sign-in names', () => {
  it('removes the Windows domain, keeps everything else', () => {
    expect(normaliseLoginName(' EXAMPLE\\ada ')).toBe('ada');
    expect(normaliseLoginName('ada')).toBe('ada');
    expect(normaliseLoginName('ada@example.org')).toBe('ada@example.org');
  });
});
