// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import api from "@/lib/api-client";
import { IApiKey } from "./index";

async function post<T>(url: string, body?: unknown): Promise<T> {
  const req = await api.post<T>(url, body);
  return req.data;
}

export const listApiKeys = (all = false) => post<IApiKey[]>("/api-keys", { all });
export const createApiKey = (data: {
  name: string;
  expiresAt: string;
  access?: "read" | "write";
}) => post<{ apiKey: IApiKey; token: string }>("/api-keys/create", data);
export const revokeApiKey = (apiKeyId: string) =>
  post<void>("/api-keys/revoke", { apiKeyId });
