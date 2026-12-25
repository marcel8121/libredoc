import api from "@/lib/api-client";

export type AiAction =
  | "improve"
  | "fixGrammar"
  | "shorter"
  | "longer"
  | "simplify"
  | "summarize"
  | "translate"
  | "custom"
  | "write"
  | "continue";

export type AiLevel = "none" | "local" | "external";

export interface AiStatus {
  enabled: boolean;
  available: boolean;
  level: AiLevel;
  allowed: boolean;
  ready: boolean;
  chatEnabled: boolean;
  chatReady: boolean;
  notice: string;
  maxInputChars: number;
}

export interface AiAdminSettings {
  enabled: boolean;
  chat: boolean;
  notice: string;
  available: boolean;
  reason: string | null;
  level: AiLevel;
  driver: string | null;
  model: string | null;
  host: string | null;
  hasKey: boolean;
  maxInputChars: number;
  maxOutputTokens: number;
  ratePerMinute: number;
  managedByServer: boolean;
  connection: AiConnection;
}

export type AiServiceType = "ollama" | "openai-compatible";

export interface AiConnection {
  serviceType: AiServiceType;
  url: string;
  model: string;
  chatModel: string;
  allowExternal: boolean;
  hasApiKey: boolean;
}

export type AiConnectionInput = Omit<AiConnection, "hasApiKey"> & { apiKey?: string; removeApiKey?: boolean };

export interface AiTestResult {
  ok: boolean;
  reason?: string;
  message?: string;
}

async function post<T>(url: string, body?: unknown): Promise<T> {
  const req = await api.post<T>(url, body);
  return req.data;
}

export const getAiStatus = () => post<AiStatus>("/ai/status");
export const getAiAdminSettings = () => post<AiAdminSettings>("/ai/settings");
export const updateAiSettings = (data: { enabled?: boolean; chat?: boolean; notice?: string }) =>
  post<AiAdminSettings>("/ai/settings/update", data);
export const saveAiConnection = (data: AiConnectionInput) => post<AiAdminSettings>("/ai/settings/connection", data);
export const removeAiConnection = () => post<AiAdminSettings>("/ai/settings/connection/remove");
export const testAiConnection = () => post<AiTestResult>("/ai/settings/test");

const STREAM_ERROR = "\u0000LIBREDOC_AI_ERROR:";

export interface AiGenerateInput {
  action: AiAction;
  text?: string;
  prompt?: string;
  language?: string;
}

export async function streamAiText(
  input: AiGenerateInput,
  onText: (text: string) => void,
  signal?: AbortSignal,
): Promise<string> {
  const res = await fetch("/api/ai/generate", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    signal,
  });
  if (!res.ok || !res.body) {
    let message = res.status === 429 ? "Too many requests. Please wait a moment." : `HTTP ${res.status}`;
    try {
      const body = await res.json();
      if (body?.message) message = body.message;
    } catch {
    }
    throw new Error(Array.isArray(message) ? message.join(", ") : message);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    const errorAt = text.indexOf(STREAM_ERROR);
    if (errorAt >= 0) throw new Error(text.slice(errorAt + STREAM_ERROR.length));
    onText(text);
  }
  text += decoder.decode();
  if (text.includes(STREAM_ERROR)) throw new Error(text.split(STREAM_ERROR)[1]);
  return text;
}
