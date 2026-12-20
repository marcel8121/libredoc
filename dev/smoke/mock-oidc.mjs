// LibreDoc Test-Hilfe: minimaler OpenID-Connect-Anbieter (nur fuer Rauchtests, NICHT fuer den Betrieb).
// Steuerung: POST /_user {sub,email,email_verified,name,groups,groupClaim,omitEmail}, POST /_tamper {nonce:true}
import http from "node:http";
import crypto from "node:crypto";

const PORT = 9000;
const ISSUER = process.env.ISSUER || "http://oidc-test:9000";
const SECRET = "test-secret";
const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" };
const b64u = (b) => Buffer.from(b).toString("base64url");
const codes = new Map();
let user = { sub: "u-1", email: "ada@example.org", email_verified: true, name: "Ada Lovelace", groups: [] };
let tamper = {};

function sign(payload) {
  const h = b64u(JSON.stringify({ alg: "RS256", kid: "k1", typ: "JWT" }));
  const p = b64u(JSON.stringify(payload));
  const s = crypto.sign("RSA-SHA256", Buffer.from(`${h}.${p}`), privateKey);
  return `${h}.${p}.${b64u(s)}`;
}
function claimsFor(u) {
  const c = { sub: u.sub, name: u.name };
  if (!u.omitEmail) { c.email = u.email; c.email_verified = u.email_verified; }
  c[u.groupClaim || "groups"] = u.groups;
  return c;
}
const body = (req) => new Promise((r) => { let d = ""; req.on("data", (c) => (d += c)); req.on("end", () => r(d)); });
const json = (res, code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };

http.createServer(async (req, res) => {
  const url = new URL(req.url, ISSUER);
  const base = ISSUER.replace(/\/$/, "");
  if (url.pathname === "/.well-known/openid-configuration") {
    return json(res, 200, {
      issuer: ISSUER, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`,
      userinfo_endpoint: `${base}/userinfo`, jwks_uri: `${base}/jwks`, response_types_supported: ["code"],
      subject_types_supported: ["public"], id_token_signing_alg_values_supported: ["RS256"],
      code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["client_secret_post", "client_secret_basic"],
    });
  }
  if (url.pathname === "/jwks") return json(res, 200, { keys: [jwk] });
  if (url.pathname === "/_user" && req.method === "POST") { user = { ...JSON.parse(await body(req)) }; return json(res, 200, { ok: true }); }
  if (url.pathname === "/_tamper" && req.method === "POST") { tamper = JSON.parse(await body(req)); return json(res, 200, { ok: true }); }
  if (url.pathname === "/authorize") {
    const q = url.searchParams;
    if (q.get("response_type") !== "code" || q.get("code_challenge_method") !== "S256" || !q.get("code_challenge") || !q.get("state") || !q.get("nonce")) {
      res.writeHead(400); return res.end("bad request");
    }
    const code = crypto.randomBytes(16).toString("hex");
    codes.set(code, { nonce: q.get("nonce"), challenge: q.get("code_challenge"), redirect: q.get("redirect_uri"), client: q.get("client_id"), scope: q.get("scope"), user: { ...user } });
    const to = new URL(q.get("redirect_uri"));
    to.searchParams.set("code", code); to.searchParams.set("state", tamper.state ? "wrong" : q.get("state"));
    res.writeHead(302, { location: to.toString() }); return res.end();
  }
  if (url.pathname === "/token" && req.method === "POST") {
    const f = new URLSearchParams(await body(req));
    let cid = f.get("client_id"), sec = f.get("client_secret");
    const basic = req.headers.authorization?.startsWith("Basic ") ? Buffer.from(req.headers.authorization.slice(6), "base64").toString().split(":") : null;
    if (basic) { cid = decodeURIComponent(basic[0]); sec = decodeURIComponent(basic[1] ?? ""); }
    const entry = codes.get(f.get("code"));
    if (!entry || sec !== SECRET || cid !== entry.client || f.get("redirect_uri") !== entry.redirect) return json(res, 400, { error: "invalid_grant" });
    codes.delete(f.get("code"));
    const verifier = f.get("code_verifier") || "";
    if (crypto.createHash("sha256").update(verifier).digest("base64url") !== entry.challenge) return json(res, 400, { error: "invalid_grant", error_description: "pkce" });
    const now = Math.floor(Date.now() / 1000);
    const claims = claimsFor(entry.user);
    const idPayload = { iss: tamper.iss ? "https://evil.example" : ISSUER, aud: entry.client, iat: now, exp: now + 300, nonce: tamper.nonce ? "wrong" : entry.nonce, ...claims };
    if (tamper.noGroupsInIdToken) delete idPayload[entry.user.groupClaim || "groups"];
    if (tamper.minimalIdToken) { delete idPayload.email; delete idPayload.email_verified; delete idPayload.name; }
    const access = "at-" + crypto.randomBytes(8).toString("hex");
    codes.set("at:" + access, { user: entry.user });
    return json(res, 200, { access_token: access, token_type: "Bearer", expires_in: 300, id_token: sign(idPayload), scope: entry.scope });
  }
  if (url.pathname === "/userinfo") {
    const e = codes.get("at:" + (req.headers.authorization || "").replace("Bearer ", ""));
    if (!e) { res.writeHead(401); return res.end(); }
    return json(res, 200, claimsFor(e.user));
  }
  res.writeHead(404); res.end("not found");
}).listen(PORT, () => console.log("mock oidc on", PORT, "issuer", ISSUER));
