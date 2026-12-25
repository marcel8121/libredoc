export type AiLevel = 'none' | 'local' | 'external';

export const SUPPORTED_DRIVERS = ['openai-compatible', 'ollama', 'openai'] as const;
export type AiDriver = (typeof SUPPORTED_DRIVERS)[number];

export type AiDisabledReason =
  | 'not-configured'
  | 'model-missing'
  | 'driver-unsupported'
  | 'url-missing'
  | 'url-invalid'
  | 'private-network-not-allowed'
  | 'external-not-allowed'
  | 'unreachable-name';

export type AiConfig = {
  available: boolean;
  reason?: AiDisabledReason;
  level: AiLevel;
  driver?: string;
  model?: string;
  chatModel?: string;
  baseUrl?: string;
  host?: string;
  apiKey?: string;
  maxOutputTokens: number;
  timeoutMs: number;
  disableThinking: boolean;
};

export const MAX_INPUT_CHARS = 30_000;
export const MAX_PROMPT_CHARS = 2_000;

export type RawAiEnv = {
  driver?: string;
  model?: string;
  chatModel?: string;
  openAiUrl?: string;
  openAiKey?: string;
  ollamaUrl?: string;
  allowExternal?: string;
  maxOutputTokens?: string;
  timeoutSeconds?: string;
  disableThinking?: string;
};

const clamp = (raw: string | undefined, fallback: number, min: number, max: number) => {
  const n = Number.parseInt(String(raw ?? '').trim(), 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export const isTrue = (v: unknown) => String(v ?? '').trim().toLowerCase() === 'true';

export function resolveBaseUrl(env: RawAiEnv): { url?: string; reason?: AiDisabledReason } {
  const driver = (env.driver ?? '').trim();
  let raw: string | undefined;
  if (driver === 'openai') raw = env.openAiUrl?.trim() || 'https://api.openai.com/v1';
  else if (driver === 'openai-compatible') raw = env.openAiUrl?.trim();
  else if (driver === 'ollama') {
    const base = (env.ollamaUrl?.trim() || 'http://localhost:11434').replace(/\/+$/, '');
    raw = base.endsWith('/v1') ? base : `${base}/v1`;
  }
  if (!raw) return { reason: 'url-missing' };
  try {
    const u = new URL(raw);
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.hash) {
      return { reason: 'url-invalid' };
    }
    return { url: raw.replace(/\/+$/, '') };
  } catch {
    return { reason: 'url-invalid' };
  }
}

export function baseConfig(env: RawAiEnv): AiConfig {
  const common = {
    maxOutputTokens: clamp(env.maxOutputTokens, 2000, 64, 8000),
    timeoutMs: clamp(env.timeoutSeconds, 120, 10, 600) * 1000,
    disableThinking: isTrue(env.disableThinking),
  };
  const driver = (env.driver ?? '').trim();
  if (!driver) return { available: false, reason: 'not-configured', level: 'none', ...common };
  if (!(SUPPORTED_DRIVERS as readonly string[]).includes(driver)) {
    return { available: false, reason: 'driver-unsupported', level: 'none', driver, ...common };
  }
  const model = (env.model ?? '').trim();
  if (!model) return { available: false, reason: 'model-missing', level: 'none', driver, ...common };
  const { url, reason } = resolveBaseUrl(env);
  if (!url) return { available: false, reason, level: 'none', driver, model, ...common };
  return {
    available: true,
    level: 'none',
    driver,
    model,
    chatModel: env.chatModel?.trim() || undefined,
    baseUrl: url,
    host: new URL(url).host,
    apiKey: env.openAiKey?.trim() || undefined,
    ...common,
  };
}

export type ExternalPolicy = { allowExternal: boolean };

export function applyLevel(cfg: AiConfig, isPrivate: boolean, allowExternal: boolean): AiConfig {
  if (!cfg.available) return cfg;
  if (isPrivate) return { ...cfg, level: 'local' };
  if (!allowExternal) return { ...cfg, available: false, reason: 'external-not-allowed', level: 'external' };
  return { ...cfg, level: 'external' };
}
