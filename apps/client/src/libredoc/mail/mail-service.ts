// LibreDoc (AGPL-3.0).
import api from "@/lib/api-client";

export type MailWarning =
  | "log-driver"
  | "external-provider"
  | "no-host"
  | "no-from-address"
  | "tls-disabled"
  | "tls-optional"
  | "no-credentials";

export interface MailStatus {
  driver: string;
  sends: boolean;
  ready: boolean;
  fromAddress: string | null;
  fromName: string;
  host: string | null;
  port: number | null;
  tls: "implicit" | "starttls-required" | "starttls-optional" | "none" | null;
  hasCredentials: boolean;
  blockedDomains: string[];
  warnings: MailWarning[];
}

export interface TestMailResult {
  sent: boolean;
  reason?: "not-configured" | "recipient-blocked" | "failed";
  error?: string;
}

export const getMailAvailable = async (): Promise<{ available: boolean }> =>
  (await api.post<{ available: boolean }>("/mail-settings/available")).data;

export const getMailStatus = async (): Promise<MailStatus> =>
  (await api.post<MailStatus>("/mail-settings/status")).data;

export const sendTestMail = async (): Promise<TestMailResult> =>
  (await api.post<TestMailResult>("/mail-settings/test")).data;
