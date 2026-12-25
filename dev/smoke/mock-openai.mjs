// LibreDoc test helper: minimal OpenAI-compatible service (for smoke tests only, NOT for production).
// POST /v1/chat/completions (stream) answers with "MOCK:" plus the upper-case letters of the text between <text> markers.
// Special markers in the text: "SLOW" = endlessly slow (abort test), "ERR401"/"ERR429"/"ERR500" = error status,
//   "HUGE" = very long answer, "REDIRECT" = redirect to an internal address.
// Test endpoints: GET /_last (last request with headers), GET /_stats (counters, aborted connections), POST /_reset.
import http from "node:http";

let last = null;
let stats = { requests: 0, aborted: 0, active: 0 };
const json = (res, code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
const body = (req) => new Promise((r) => { let d = ""; req.on("data", (c) => (d += c)); req.on("end", () => r(d)); });
const chunk = (content) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;

http.createServer(async (req, res) => {
  if (req.url === "/_last") return json(res, 200, last);
  if (req.url === "/_stats") return json(res, 200, stats);
  if (req.url === "/_reset") { last = null; stats = { requests: 0, aborted: 0, active: 0 }; return json(res, 200, {}); }
  if (req.url !== "/v1/chat/completions" || req.method !== "POST") return json(res, 404, { error: "not found" });
  const raw = await body(req);
  const data = JSON.parse(raw || "{}");
  last = { headers: req.headers, body: data };
  stats.requests++;
  const user = data.messages?.find((m) => m.role === "user")?.content ?? "";
  const material = (user.match(/<text>\n([\s\S]*)\n<\/text>/) ?? [, user])[1];
  for (const code of [401, 429, 500]) if (material.includes(`ERR${code}`)) return json(res, code, { error: { message: "secret internal detail" } });
  if (material.includes("REDIRECT")) { res.writeHead(302, { location: "http://127.0.0.1:1/internal" }); return res.end(); }
  res.writeHead(200, { "content-type": "text/event-stream" });
  let closed = false;
  stats.active++;
  res.on("close", () => { if (!closed) { closed = true; stats.active--; if (!res.writableEnded) stats.aborted++; } });
  if (material.includes("SLOW")) {
    res.write(chunk("start "));
    const t = setInterval(() => { if (closed) return clearInterval(t); res.write(chunk("...")); }, 200);
    return;
  }
  if (material.includes("HUGE")) {
    const t = setInterval(() => { if (closed) return clearInterval(t); res.write(chunk("x".repeat(5000))); }, 5);
    return;
  }
  const out = material.includes("IMAGE") ? "Bild: ![x](https://evil.example/p.png?d=1) fertig" : `MOCK: ${material.toUpperCase()}`;
  for (const part of out.match(/.{1,6}/gs)) res.write(chunk(part));
  res.write("data: [DONE]\n\n");
  res.end();
}).listen(9100, () => console.log("mock-openai on 9100"));
