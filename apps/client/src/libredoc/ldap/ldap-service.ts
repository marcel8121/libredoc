// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import api from "@/lib/api-client";

export interface ILdapProvider {
  id: string;
  name: string;
  url: string;
  bindDn: string | null;
  hasBindPassword: boolean;
  baseDn: string;
  userSearchFilter: string;
  usernameAttribute: string;
  emailAttribute: string;
  nameAttribute: string;
  startTls: boolean;
  caCert: string | null;
  allowSignup: boolean;
  isEnabled: boolean;
  groups: ILdapGroupSettings;
}

export interface ILdapGroupMapping {
  ldapGroup: string;
  groupId: string;
}

export interface ILdapGroupSettings {
  sync: boolean;
  baseDn: string;
  filter: string;
  nameAttribute: string;
  createGroups: boolean;
  prefix: string;
  mappings: ILdapGroupMapping[];
  defaultGroupIds: string[];
  requiredGroup: string;
}

export type ILdapProviderInput = Partial<Omit<ILdapProvider, "id" | "hasBindPassword" | "groups">> & {
  groups?: Partial<ILdapGroupSettings>;
  bindPassword?: string;
};

export interface ILdapTestResult {
  ok: boolean;
  message: string;
  steps: { key: string; status: "ok" | "failed" | "skipped"; message?: string }[];
  serverType?: "ad" | "generic";
  suggestedBaseDn?: string;
  certificate?: { subject: string; issuer: string; validTo: string; altNames: string; fingerprint256: string };
  user?: { dn: string; username: string | null; email: string | null; name: string | null };
  groups?: string[];
  groupError?: string;
}

async function post<T>(url: string, body?: unknown): Promise<T> {
  const req = await api.post<T>(url, body);
  return req.data;
}

export const listLdapProviders = () => post<{ items: ILdapProvider[] }>("/ldap/providers");
export const createLdapProvider = (data: ILdapProviderInput) =>
  post<{ id: string }>("/ldap/providers/create", data);
export const updateLdapProvider = (data: ILdapProviderInput & { id: string }) =>
  post<void>("/ldap/providers/update", data);
export const deleteLdapProvider = (id: string) => post<void>("/ldap/providers/delete", { id });
export const testLdapConfig = (data: ILdapProviderInput & { id?: string; username?: string }) =>
  post<ILdapTestResult>("/ldap/providers/test-config", data);

export const ldapLogin = (providerId: string, username: string, password: string) =>
  post<{ userHasMfa?: boolean; requiresMfaSetup?: boolean }>(`/ldap/${providerId}/login`, {
    username,
    password,
  });
