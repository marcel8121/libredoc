// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
export type LdapAttributeMap = {
  username: string;
  email: string;
  name: string;
};

export const DEFAULT_LDAP_ATTRIBUTES: LdapAttributeMap = {
  username: 'uid',
  email: 'mail',
  name: 'cn',
};

export const DEFAULT_LDAP_FILTER = '(|(uid={{username}})(mail={{username}}))';

export function escapeLdapFilterValue(value: string): string {
  return value.replace(/[\\*()\u0000]/g, (c) =>
    '\\' + c.charCodeAt(0).toString(16).padStart(2, '0'),
  );
}

/** DOMAIN\name becomes name. */
export function normaliseLoginName(value: string): string {
  const name = value.trim();
  return /^[^\\@\s]+\\(.+)$/.exec(name)?.[1].trim() ?? name;
}

export function buildLdapFilter(
  template: string | null | undefined,
  username: string,
) {
  const tpl = (template || DEFAULT_LDAP_FILTER).trim();
  const safe = escapeLdapFilterValue(username);
  const filter = tpl.split('{{username}}').join(safe);
  return filter.startsWith('(') ? filter : `(${filter})`;
}

export function firstValue(v: unknown): string | null {
  if (Array.isArray(v)) v = v[0];
  if (Buffer.isBuffer(v)) v = v.toString('utf8');
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return s || null;
}

export function ldapSubject(entry: Record<string, any>): string {
  const uuid = firstValue(entry.entryUUID);
  if (uuid) return `uuid:${uuid.toLowerCase()}`;
  const guid = entry.objectGUID;
  if (Buffer.isBuffer(guid)) return `guid:${guid.toString('hex')}`;
  return `dn:${String(entry.dn).toLowerCase()}`;
}

export function isLdapUrl(url: string) {
  return /^ldaps?:\/\/[^\s/]+(:\d+)?\/?$/i.test(url.trim());
}

export function isSecureTransport(url: string, startTls: boolean): boolean {
  const u = (url ?? '').trim().toLowerCase();
  if (u.startsWith('ldaps://')) return true;
  return u.startsWith('ldap://') && startTls === true;
}

export const DEFAULT_GROUP_FILTER =
  '(|(member={{dn}})(uniqueMember={{dn}})(memberUid={{username}}))';
export const AD_NESTED_GROUP_FILTER =
  '(&(objectClass=group)(member:1.2.840.113556.1.4.1941:={{dn}}))';

export type GroupMapping = { ldapGroup: string; groupId: string };

export type GroupConfig = {
  sync: boolean;
  baseDn: string;
  filter: string;
  nameAttribute: string;
  createGroups: boolean;
  prefix: string;
  mappings: GroupMapping[];
  defaultGroupIds: string[];
  requiredGroup: string;
};

export const DEFAULT_GROUP_CONFIG: GroupConfig = {
  sync: false,
  baseDn: '',
  filter: DEFAULT_GROUP_FILTER,
  nameAttribute: 'cn',
  createGroups: false,
  prefix: '',
  mappings: [],
  defaultGroupIds: [],
  requiredGroup: '',
};

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const str = (v: unknown, max: number) =>
  typeof v === 'string' ? v.trim().slice(0, max) : '';

export function normalizeGroupConfig(raw: any, syncFlag = false): GroupConfig {
  const mappings: GroupMapping[] = Array.isArray(raw?.mappings)
    ? raw.mappings
        .map((m: any) => ({
          ldapGroup: str(m?.ldapGroup, 500),
          groupId: str(m?.groupId, 64),
        }))
        .filter((m: GroupMapping) => m.ldapGroup && UUID_RE.test(m.groupId))
        .slice(0, 500)
    : [];
  return {
    sync: syncFlag === true,
    baseDn: str(raw?.baseDn, 500),
    filter: str(raw?.filter, 500) || DEFAULT_GROUP_FILTER,
    nameAttribute:
      /^[A-Za-z][A-Za-z0-9-]*$/.test(str(raw?.nameAttribute, 60))
        ? str(raw?.nameAttribute, 60)
        : 'cn',
    createGroups: raw?.createGroups === true,
    prefix: str(raw?.prefix, 100),
    mappings,
    defaultGroupIds: Array.isArray(raw?.defaultGroupIds)
      ? raw.defaultGroupIds
          .filter((g: unknown) => typeof g === 'string' && UUID_RE.test(g))
          .slice(0, 100)
      : [],
    requiredGroup: str(raw?.requiredGroup, 500),
  };
}

export function buildGroupFilter(
  template: string | null | undefined,
  userDn: string,
  username: string,
) {
  const tpl = (template || DEFAULT_GROUP_FILTER).trim();
  const filter = tpl
    .split('{{dn}}')
    .join(escapeLdapFilterValue(userDn))
    .split('{{username}}')
    .join(escapeLdapFilterValue(username));
  return filter.startsWith('(') ? filter : `(${filter})`;
}

export type DirGroup = { dn: string; name: string | null };

const lower = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

export function groupMatches(g: DirGroup, ref: string): boolean {
  const r = lower(ref);
  if (!r) return false;
  return lower(g.dn) === r || lower(g.name) === r;
}

export function passesRequiredGroup(
  cfg: Pick<GroupConfig, 'requiredGroup'>,
  groups: DirGroup[],
): boolean {
  if (!cfg.requiredGroup) return true;
  return groups.some((g) => groupMatches(g, cfg.requiredGroup));
}

export function createdGroupName(
  g: DirGroup,
  cfg: Pick<GroupConfig, 'createGroups' | 'prefix'>,
): string | null {
  if (!cfg.createGroups || !g.name) return null;
  let name = g.name.trim();
  if (cfg.prefix) {
    if (!lower(name).startsWith(lower(cfg.prefix))) return null;
    name = name.slice(cfg.prefix.length).replace(/^[\s_-]+/, '');
  }
  name = name.slice(0, 100);
  return name.length >= 2 ? name : null;
}

export type GroupPlan = {
  fixedGroupIds: Set<string>;
  createNames: string[];
};

export function planGroupTargets(
  cfg: GroupConfig,
  dirGroups: DirGroup[],
): GroupPlan {
  const fixedGroupIds = new Set<string>(cfg.defaultGroupIds);
  const createNames = new Set<string>();
  for (const g of dirGroups) {
    const mapped = cfg.mappings.filter((m) => groupMatches(g, m.ldapGroup));
    for (const m of mapped) fixedGroupIds.add(m.groupId);
    if (mapped.length === 0) {
      const name = createdGroupName(g, cfg);
      if (name) createNames.add(name);
    }
  }
  return { fixedGroupIds, createNames: [...createNames] };
}

export function planMembership(
  desired: Set<string>,
  current: Set<string>,
  managed: Set<string>,
): { add: string[]; remove: string[] } {
  const add = [...desired].filter((id) => !current.has(id));
  const remove = [...current].filter(
    (id) => managed.has(id) && !desired.has(id),
  );
  return { add, remove };
}
