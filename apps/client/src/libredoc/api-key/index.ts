// LibreDoc (AGPL-3.0).
import api from "@/lib/api-client";

export interface IApiKey {
  id: string;
  name: string;
  createdAt: string;
  expiresAt?: string | null;
  lastUsedAt?: string | null;
  scopes?: string[];
  creatorId?: string;
  creatorName?: string | null;
}

export async function getApiKeys(params?: { adminView?: boolean }) {
  return (await api.post<IApiKey[]>("/api-keys", { all: params?.adminView === true })).data;
}
