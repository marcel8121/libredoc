// LibreDoc (AGPL-3.0).
import { ILdapGroupSettings, ILdapProvider, ILdapProviderInput } from "./ldap-service";

export type ServerType = "ad" | "generic";
export type Encryption = "ldaps" | "starttls";

export const DEFAULT_GROUP_FILTER =
  "(|(member={{dn}})(uniqueMember={{dn}})(memberUid={{username}}))";
export const AD_NESTED_GROUP_FILTER =
  "(&(objectClass=group)(member:1.2.840.113556.1.4.1941:={{dn}}))";

const PRESETS = {
  ad: {
    userSearchFilter:
      "(&(objectCategory=person)(objectClass=user)(|(sAMAccountName={{username}})(userPrincipalName={{username}})))",
    usernameAttribute: "sAMAccountName",
    emailAttribute: "mail",
    nameAttribute: "displayName",
  },
  generic: {
    userSearchFilter: "(|(uid={{username}})(mail={{username}}))",
    usernameAttribute: "uid",
    emailAttribute: "mail",
    nameAttribute: "cn",
  },
};

export const emptyGroups: ILdapGroupSettings = {
  sync: false,
  baseDn: "",
  filter: DEFAULT_GROUP_FILTER,
  nameAttribute: "cn",
  createGroups: false,
  prefix: "",
  mappings: [],
  defaultGroupIds: [],
  requiredGroup: "",
};

export type LdapForm = {
  serverType: ServerType;
  name: string;
  host: string;
  port: string;
  encryption: Encryption;
  caCert: string;
  bindDn: string;
  bindPassword: string;
  baseDn: string;
  userSearchFilter: string;
  usernameAttribute: string;
  emailAttribute: string;
  nameAttribute: string;
  allowSignup: boolean;
  isEnabled: boolean;
  groups: ILdapGroupSettings;
};

export const defaultPort = (e: Encryption) => (e === "ldaps" ? "636" : "389");

export function withServerType(form: LdapForm, serverType: ServerType): LdapForm {
  return {
    ...form,
    ...PRESETS[serverType],
    serverType,
    groups: {
      ...form.groups,
      filter: serverType === "ad" ? AD_NESTED_GROUP_FILTER : DEFAULT_GROUP_FILTER,
    },
  };
}

export const emptyForm: LdapForm = withServerType(
  {
    serverType: "ad",
    name: "",
    host: "",
    port: "636",
    encryption: "ldaps",
    caCert: "",
    bindDn: "",
    bindPassword: "",
    baseDn: "",
    userSearchFilter: "",
    usernameAttribute: "",
    emailAttribute: "",
    nameAttribute: "",
    allowSignup: true,
    isEnabled: true,
    groups: emptyGroups,
  },
  "ad",
);

export function parseAddress(url: string): Pick<LdapForm, "host" | "port" | "encryption"> {
  const m = /^(ldaps?):\/\/(\[[^\]]+\]|[^:/\s]+)(?::(\d+))?\/?$/i.exec(url.trim());
  const encryption: Encryption = m?.[1].toLowerCase() === "ldap" ? "starttls" : "ldaps";
  return { encryption, host: m?.[2] ?? "", port: m?.[3] ?? defaultPort(encryption) };
}

export const addressOf = (f: Pick<LdapForm, "host" | "port" | "encryption">) =>
  `${f.encryption === "ldaps" ? "ldaps" : "ldap"}://${f.host.trim()}:${f.port}`;

export const validAddress = (f: LdapForm) =>
  /^(\[[0-9a-f:]+\]|[^\s:/@]+)$/i.test(f.host.trim()) &&
  /^\d{1,5}$/.test(f.port) &&
  Number(f.port) > 0 &&
  Number(f.port) < 65536;

export function fromProvider(p: ILdapProvider): LdapForm {
  return {
    ...parseAddress(p.url),
    serverType: /sAMAccountName/i.test(p.userSearchFilter) ? "ad" : "generic",
    name: p.name,
    caCert: p.caCert ?? "",
    bindDn: p.bindDn ?? "",
    bindPassword: "",
    baseDn: p.baseDn,
    userSearchFilter: p.userSearchFilter,
    usernameAttribute: p.usernameAttribute,
    emailAttribute: p.emailAttribute,
    nameAttribute: p.nameAttribute,
    allowSignup: p.allowSignup,
    isEnabled: p.isEnabled,
    groups: { ...emptyGroups, ...p.groups },
  };
}

export function toInput(f: LdapForm): ILdapProviderInput {
  return {
    name: f.name.trim() || (f.serverType === "ad" ? "Active Directory" : "LDAP"),
    url: addressOf(f),
    startTls: f.encryption === "starttls",
    caCert: f.caCert,
    bindDn: f.bindDn,
    baseDn: f.baseDn,
    userSearchFilter: f.userSearchFilter,
    usernameAttribute: f.usernameAttribute,
    emailAttribute: f.emailAttribute,
    nameAttribute: f.nameAttribute,
    allowSignup: f.allowSignup,
    isEnabled: f.isEnabled,
    groups: {
      ...f.groups,
      mappings: f.groups.mappings.filter((m) => m.ldapGroup.trim() && m.groupId),
    },
    ...(f.bindPassword ? { bindPassword: f.bindPassword } : {}),
  };
}
