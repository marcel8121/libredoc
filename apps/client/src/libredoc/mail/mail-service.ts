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
  managedByServer: boolean;
  settings: MailForm;
}

export type MailEncryption = "starttls" | "tls";

export interface MailForm {
  host: string;
  port: number | null;
  encryption: MailEncryption;
  username: string;
  fromAddress: string;
  fromName: string;
  hasPassword: boolean;
}

export type MailSettingsInput = Omit<MailForm, "port" | "hasPassword"> & { port: number; password?: string };

export interface TestMailResult {
  sent: boolean;
  reason?: "not-configured" | "recipient-blocked" | "failed";
  hint?: "auth" | "connection" | "certificate" | "encryption" | "address";
  error?: string;
}

export const getMailAvailable = async (): Promise<{ available: boolean }> =>
  (await api.post<{ available: boolean }>("/mail-settings/available")).data;

export const getMailStatus = async (): Promise<MailStatus> =>
  (await api.post<MailStatus>("/mail-settings/status")).data;

export const sendTestMail = async (): Promise<TestMailResult> =>
  (await api.post<TestMailResult>("/mail-settings/test")).data;

export const updateMailSettings = async (input: MailSettingsInput): Promise<MailStatus> =>
  (await api.post<MailStatus>("/mail-settings/update", input)).data;

export const removeMailSettings = async (): Promise<MailStatus> =>
  (await api.post<MailStatus>("/mail-settings/remove")).data;
