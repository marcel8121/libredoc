// LibreDoc: browser check of the FIRST INSTALLATION (no workspace yet). The bug this test prevents: the setup page
// triggered an endless loop of requests (/api/workspace/public, /api/announcements/public) and stayed blank.
// Prerequisite: fresh stack without an account (empty database), reachable at BASE, and Chrome with a debug port:
//   google-chrome --headless=new --no-sandbox --remote-debugging-port=9333 --user-data-dir=$(mktemp -d) about:blank &
//   docker run --rm --network host -v $PWD/dev/smoke:/w -w /w -e BASE=http://localhost:3999 node:26-slim node fresh-install-check.mjs
// Exit code 0 = all good. Description: dev/smoke/README.md
const BASE = process.env.BASE || 'http://localhost:3000';
const DEBUG = process.env.DEBUG_URL || 'http://localhost:9333';
const MAX_API_CALLS = 6; // per address; a loop produces hundreds

const tabs = await (await fetch(DEBUG + '/json')).json();
const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const pend = new Map();
const calls = {};
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); }
  if (d.method === 'Network.requestWillBeSent') {
    const u = d.params.request.url.replace(BASE, '').split('?')[0];
    if (u.startsWith('/api')) calls[u] = (calls[u] || 0) + 1;
  }
};
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Network.enable'); await send('Page.enable');
await send('Page.navigate', { url: BASE + '/' });
await new Promise((r) => setTimeout(r, 9000));
const r = await send('Runtime.evaluate', { expression: 'location.pathname + "|" + document.body.innerText', returnByValue: true });
const [path, text] = String(r.result.result.value).split(/\|(.*)/s);
ws.close();

let fail = 0;
const check = (name, ok, extra = '') => { console.log((ok ? 'OK   ' : 'FAIL ') + name + (ok ? '' : ' ' + extra)); if (!ok) fail = 1; };
check('redirect to setup', path === '/setup/register', path);
check('form "Create workspace" is visible (page not blank)', /Create workspace/i.test(text), JSON.stringify(text.slice(0, 80)));
for (const u of ['/api/workspace/public', '/api/announcements/public']) {
  check(`${u}: at most ${MAX_API_CALLS} requests (no loop)`, (calls[u] || 0) <= MAX_API_CALLS, `${calls[u]} Anfragen`);
}
process.exit(fail);
