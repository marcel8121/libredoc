// LibreDoc (AGPL-3.0). Derived from LT4-Docs (https://github.com/Lolotron4/LT4-Docs_a_Docmost-Fork, AGPL-3.0).
import api from "@/lib/api-client";

export interface IShareGuardSettings {
  expiresAt: string | null;
  hasPassword: boolean;
  maxExpiryDays: number;
}

async function post<T>(url: string, body?: unknown): Promise<T> {
  const req = await api.post<T>(url, body);
  return req.data;
}

export const getShareGuardSettings = (shareId: string) =>
  post<IShareGuardSettings>("/share-guard/settings", { shareId });

export const updateShareGuard = (data: {
  shareId: string;
  expiresAt?: string | null;
  password?: string | null;
}) => post<IShareGuardSettings>("/share-guard/update", data);

export type UnlockResult = { ok: boolean; status?: number };

export async function unlockShare(shareId: string, password: string): Promise<UnlockResult> {
  try {
    await post<{ ok: true }>("/share-guard/unlock", { shareId, password });
    return { ok: true };
  } catch (err) {
    return { ok: false, status: (err as any)?.response?.status };
  }
}

export type ShareGateReason =
  | { kind: "expired" }
  | { kind: "password"; shareId: string };

export function shareGateReason(error: unknown): ShareGateReason | null {
  const data = (error as any)?.response?.data;
  if (data?.code === "SHARE_EXPIRED") return { kind: "expired" };
  if (data?.code === "SHARE_PASSWORD_REQUIRED" && typeof data.shareId === "string") {
    return { kind: "password", shareId: data.shareId };
  }
  return null;
}

export function endOfDayIso(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d, 23, 59, 59).toISOString();
}

export function toDayInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
