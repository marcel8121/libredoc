// LibreDoc (AGPL-3.0).
import { Agent, fetch as undiciFetch } from 'undici';
import { PinnedAddress } from '../../integrations/outbound/outbound-url.guard';

export class AiProviderError extends Error {
  constructor(
    readonly code: 'auth' | 'rate' | 'model' | 'unavailable' | 'bad-response' | 'too-long' | 'timeout' | 'empty',
    message: string,
  ) {
    super(message);
    this.name = 'AiProviderError';
  }
}

export type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string };

export type ProviderRequest = {
  baseUrl: string;
  pinned: PinnedAddress;
  apiKey?: string;
  model: string;
  messages: ChatMessage[];
  maxOutputTokens: number;
  timeoutMs: number;
  disableThinking?: boolean;
  signal?: AbortSignal;
};

export function parseSseLine(line: string): string | null | 'done' {
  const trimmed = line.trim();
  if (!trimmed.startsWith('data:')) return null;
  const payload = trimmed.slice(5).trim();
  if (!payload) return null;
  if (payload === '[DONE]') return 'done';
  try {
    const json = JSON.parse(payload);
    const delta = json?.choices?.[0]?.delta?.content;
    return typeof delta === 'string' && delta ? delta : null;
  } catch {
    return null;
  }
}

export function statusToError(status: number): AiProviderError {
  if (status === 401 || status === 403) return new AiProviderError('auth', 'The AI service rejected the access key.');
  if (status === 404) return new AiProviderError('model', 'The configured AI model or address was not found.');
  if (status === 429) return new AiProviderError('rate', 'The AI service is busy. Please try again later.');
  return new AiProviderError('unavailable', 'The AI service is not available.');
}

function assertAnswer(produced: number) {
  if (produced === 0) {
    throw new AiProviderError('empty', 'The AI service returned no answer. Please try again.');
  }
}

export async function* streamChat(req: ProviderRequest): AsyncGenerator<string> {
  const pinned = req.pinned;
  const agent = new Agent({
    allowH2: false,
    connect: {
      timeout: 15_000,
      lookup: ((_h: string, options: any, cb: any) => {
        if (options?.all) cb(null, [{ address: pinned.address, family: pinned.family }]);
        else cb(null, pinned.address, pinned.family);
      }) as any,
    },
    headersTimeout: req.timeoutMs,
    bodyTimeout: req.timeoutMs,
  });
  const maxChars = req.maxOutputTokens * 6;
  let produced = 0;
  try {
    let res: Awaited<ReturnType<typeof undiciFetch>>;
    try {
      res = await undiciFetch(`${req.baseUrl}/chat/completions`, {
        method: 'POST',
        dispatcher: agent,
        redirect: 'manual',
        signal: req.signal,
        headers: {
          'content-type': 'application/json',
          accept: 'text/event-stream',
          ...(req.apiKey ? { authorization: `Bearer ${req.apiKey}` } : {}),
        },
        body: JSON.stringify({
          model: req.model,
          messages: req.messages,
          stream: true,
          max_tokens: req.maxOutputTokens,
          temperature: 0.3,
          ...(req.disableThinking ? { chat_template_kwargs: { enable_thinking: false } } : {}),
        }),
      });
    } catch (err: any) {
      if (req.signal?.aborted) return;
      if (err?.name === 'TimeoutError' || /timeout/i.test(String(err?.cause?.code ?? err?.message))) {
        throw new AiProviderError('timeout', 'The AI service took too long to answer.');
      }
      throw new AiProviderError('unavailable', 'The AI service is not reachable.');
    }
    if (res.status >= 300) {
      await res.body?.cancel().catch(() => undefined);
      throw statusToError(res.status);
    }
    if (!res.body) throw new AiProviderError('bad-response', 'The AI service sent an empty answer.');

    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for await (const chunk of res.body as any as AsyncIterable<Uint8Array>) {
        buffer += decoder.decode(chunk, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, nl);
          buffer = buffer.slice(nl + 1);
          const piece = parseSseLine(line);
          if (piece === 'done') {
            assertAnswer(produced);
            return;
          }
          if (piece) {
            produced += piece.length;
            if (produced > maxChars) throw new AiProviderError('too-long', 'The AI answer is too long.');
            yield piece;
          }
        }
        if (buffer.length > 1_000_000) throw new AiProviderError('bad-response', 'The AI service sent invalid data.');
      }
      assertAnswer(produced);
    } catch (err: any) {
      if (req.signal?.aborted) return;
      if (err instanceof AiProviderError) throw err;
      throw new AiProviderError('unavailable', 'The connection to the AI service was interrupted.');
    }
  } finally {
    await agent.close().catch(() => undefined);
  }
}
