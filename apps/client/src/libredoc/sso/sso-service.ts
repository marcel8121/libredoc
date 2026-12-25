// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import api from "@/lib/api-client";
import type { ILdapGroupSettings } from "@/libredoc/ldap/ldap-service";

export interface ISsoProvider {
  id: string;
  name: string;
  issuer: string;
  clientId: string;
  hasClientSecret: boolean;
  scopes: string;
  groupClaim: string;
  groups: ILdapGroupSettings;
  allowSignup: boolean;
  isEnabled: boolean;
  callbackUrl: string;
}

export interface ISsoProviderInput {
  name: string;
  issuer: string;
  clientId: string;
  clientSecret: string;
  scopes?: string;
  groupClaim?: string;
  allowSignup?: boolean;
  isEnabled?: boolean;
  groups?: Partial<ILdapGroupSettings>;
}

async function post<T>(url: string, body?: unknown): Promise<T> {
  return (await api.post<T>(url, body)).data;
}

export const listSsoProviders = () => post<{ items: ISsoProvider[] }>("/sso/providers");
export const createSsoProvider = (data: ISsoProviderInput) =>
  post<{ id: string; callbackUrl: string }>("/sso/providers/create", data);
export const updateSsoProvider = (data: Partial<ISsoProviderInput> & { id: string }) =>
  post<void>("/sso/providers/update", data);
export const deleteSsoProvider = (id: string) => post<void>("/sso/providers/delete", { id });

export const listLinkedAccounts = () =>
  post<{ items: { providerId: string; providerName: string; createdAt: string }[] }>("/sso/accounts");
export const unlinkAccount = (id: string) => post<void>("/sso/accounts/unlink", { id });

export function ssoLoginUrl(
  providerId: string,
  opts: { mode?: "login" | "link"; redirect?: string } = {},
) {
  const params = new URLSearchParams();
  if (opts.mode) params.set("mode", opts.mode);
  if (opts.redirect) params.set("redirect", opts.redirect);
  const query = params.toString();
  return `/api/sso/${providerId}/login${query ? `?${query}` : ""}`;
}

/** The text comes from the address bar, so only messages of LibreDoc itself are shown. */
export function knownSsoError(message: string | null, exists: (key: string) => boolean): string | null {
  if (!message) return null;
  return exists(message) ? message : "Sign-in with this provider failed.";
}
