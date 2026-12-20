import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { AiProviderError, streamChat } from './ai-provider';

let server: Server;
let lastBody: any;
let reply: (res: import('node:http').ServerResponse) => void;

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      lastBody = JSON.parse(raw);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      reply(res);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
});
afterAll(() => new Promise((r) => server.close(r)));

const run = async (extra: Record<string, unknown> = {}) => {
  const port = (server.address() as AddressInfo).port;
  const out: string[] = [];
  for await (const c of streamChat({
    baseUrl: `http://127.0.0.1:${port}/v1`,
    pinned: { address: '127.0.0.1', family: 4 } as any,
    model: 'm',
    messages: [{ role: 'user', content: 'Hi' }],
    maxOutputTokens: 100,
    timeoutMs: 5000,
    ...extra,
  })) {
    out.push(c);
  }
  return out;
};

const sse = (obj: unknown) => `data: ${JSON.stringify(obj)}\n\n`;

describe('streamChat', () => {
  it('liefert die Textstücke', async () => {
    reply = (res) => {
      res.write(sse({ choices: [{ delta: { content: 'Hal' } }] }));
      res.write(sse({ choices: [{ delta: { content: 'lo' } }] }));
      res.end('data: [DONE]\n\n');
    };
    expect(await run()).toEqual(['Hal', 'lo']);
    expect(lastBody.chat_template_kwargs).toBeUndefined();
  });

  it('meldet einen Fehler, wenn das Modell nur gedacht und keinen Text geliefert hat', async () => {
    reply = (res) => {
      res.write(sse({ choices: [{ delta: { reasoning_content: 'hmm' } }] }));
      res.write(sse({ choices: [{ delta: {}, finish_reason: 'length' }] }));
      res.end('data: [DONE]\n\n');
    };
    await expect(run()).rejects.toMatchObject({ code: 'empty' });
    reply = (res) => res.end(); // Strom ohne [DONE] und ohne Text
    await expect(run()).rejects.toBeInstanceOf(AiProviderError);
  });

  it('schaltet auf Wunsch die Denkphase ab', async () => {
    reply = (res) => {
      res.write(sse({ choices: [{ delta: { content: 'x' } }] }));
      res.end('data: [DONE]\n\n');
    };
    await run({ disableThinking: true });
    expect(lastBody.chat_template_kwargs).toEqual({ enable_thinking: false });
  });
});
