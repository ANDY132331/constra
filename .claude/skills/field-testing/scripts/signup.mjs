// Signs up, joins, and signs in before confirming, in a real browser against a stand-in for Supabase
// Auth and Resend, and checks that an address nobody proved they own never gets an account.
//
//   NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54399 NEXT_PUBLIC_SUPABASE_ANON_KEY=test npm run build
//   then `next start -p 3006 -H 127.0.0.1` with those two plus SUPABASE_SERVICE_ROLE_KEY=test
//   RESEND_API_KEY=test RESEND_BASE_URL=http://127.0.0.1:54399   (without these it would send real email)
//   node .claude/skills/field-testing/scripts/signup.mjs
// Uses the same port as offline-sync.mjs and roles.mjs, so run them one at a time.
import { chromium } from "playwright";
import http from "http";
import fs from "fs";
import { randomUUID } from "crypto";

const APP = "http://127.0.0.1:3006", OUT = ".tmp-signup";
fs.mkdirSync(OUT, { recursive: true });
const now = () => new Date().toISOString();
const CO = randomUUID();
const db = { companies: [{ id: CO, name: "Existing Co", currency: "CAD", plan: "free", invite_code: "CN-JOIN-TEST", custom_roles: [] }], profiles: [] };
const users = [], emails = [];
let failComplete = 0;

const b64 = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
const pub = (u) => ({ id: u.id, aud: "authenticated", role: "authenticated", email: u.email, email_confirmed_at: u.confirmed, app_metadata: u.app, user_metadata: {}, identities: [], created_at: u.at });
const session = (u) => { const exp = Math.floor(Date.now() / 1000) + 36000; return { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: u.id, exp, role: "authenticated", aud: "authenticated" })}.sig`, token_type: "bearer", expires_in: 36000, expires_at: exp, refresh_token: "r", user: pub(u) }; };
const newCode = (u) => (u.code = String(Math.floor(100000 + Math.random() * 900000)));

const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x"), chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const text = Buffer.concat(chunks).toString();
    let d = {}; try { d = JSON.parse(text || "{}"); } catch {}
    const send = (code, json) => { res.writeHead(code, { "Content-Type": "application/json", "Access-Control-Allow-Origin": req.headers.origin ?? "*", "Access-Control-Allow-Headers": req.headers["access-control-request-headers"] ?? "*", "Access-Control-Allow-Methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS", "Access-Control-Allow-Credentials": "true", "Access-Control-Expose-Headers": "*" }); res.end(json === undefined ? "" : JSON.stringify(json)); };
    const fail = (status, code, msg) => send(status, { code: status, error_code: code, msg });
    if (req.method === "OPTIONS") return send(204);
    const p = url.pathname, bearer = (req.headers.authorization ?? "").replace("Bearer ", ""), service = bearer === "test" && req.headers.apikey === "test" && !req.headers.origin;
    let me; try { me = users.find((u) => u.id === JSON.parse(Buffer.from(bearer.split(".")[1], "base64url")).sub); } catch {}
    if (p === "/emails") { emails.push(d); return send(200, { id: randomUUID() }); }
    if (p.startsWith("/auth/v1/admin/") && !service) return fail(403, "not_admin", "no");
    if (p === "/auth/v1/admin/users" && req.method === "POST") {
      if (users.some((u) => u.email === d.email)) return fail(422, "email_exists", "A user with this email address has already been registered");
      const u = { id: randomUUID(), email: d.email, password: d.password, confirmed: d.email_confirm ? now() : null, app: { provider: "email", ...d.app_metadata }, at: now() };
      users.push(u); return send(200, pub(u));
    }
    const one = /^\/auth\/v1\/admin\/users\/(.+)$/.exec(p);
    if (one) { const u = users.find((x) => x.id === one[1]); if (d.password) u.password = d.password; if (d.email_confirm) u.confirmed = now(); Object.assign(u.app, d.app_metadata); for (const k in u.app) if (u.app[k] === null) delete u.app[k]; return send(200, pub(u)); }
    if (p === "/auth/v1/admin/generate_link") {
      const u = users.find((x) => x.email === d.email);
      if (d.type === "signup" && u?.confirmed) return fail(422, "email_exists", "already registered");
      return send(200, { ...pub(u), action_link: "x", email_otp: newCode(u), hashed_token: "h", verification_type: d.type, redirect_to: "" });
    }
    if (p === "/auth/v1/token") {
      const u = users.find((x) => x.email === d.email && x.password === d.password);
      if (!u) return fail(400, "invalid_credentials", "Invalid login credentials");
      return u.confirmed ? send(200, session(u)) : fail(400, "email_not_confirmed", "Email not confirmed");
    }
    if (p === "/auth/v1/verify") {
      const u = users.find((x) => x.email === d.email && x.code && x.code === d.token);
      if (!u) return fail(403, "otp_expired", "Token has expired or is invalid");
      u.confirmed = now(); u.code = null; return send(200, session(u));
    }
    if (p === "/auth/v1/user") {
      if (!me) return fail(401, "bad_jwt", "no");
      if (req.method === "PUT") { if (me.password === d.password) return fail(422, "same_password", "same"); me.password = d.password; }
      return send(200, pub(me));
    }
    const rest = /^\/rest\/v1\/([a-z_]+)$/.exec(p);
    if (!rest || (!service && !me)) return send(404, { message: "not found" });
    const rows = (db[rest[1]] ??= []);
    const match = (r) => [...url.searchParams].filter(([, v]) => v.startsWith("eq.")).every(([k, v]) => String(r[k]) === v.slice(3));
    const single = (req.headers.accept ?? "").includes("vnd.pgrst.object");
    if (req.method === "GET") { const f = rows.filter(match); return !single ? send(200, f) : f.length === 1 ? send(200, f[0]) : send(406, { code: "PGRST116", details: `The result contains ${f.length} rows`, message: "no rows" }); }
    if (req.method === "POST") {
      if (rest[1] === "profiles" && failComplete > 0) { failComplete--; return send(500, { code: "XX000", message: "test failure" }); }
      const row = { id: randomUUID(), ...(Array.isArray(d) ? d[0] : d) };
      if (rows.some((r) => r.id === row.id)) return send(409, { code: "23505", message: "duplicate" });
      rows.push(row); return send(201, single ? row : [row]);
    }
    if (req.method === "DELETE") { db[rest[1]] = rows.filter((r) => !match(r)); return send(204); }
    if (req.method === "PATCH") { rows.filter(match).forEach((r) => Object.assign(r, d)); return send(204); }
    send(405, {});
  });
});
await new Promise((r) => server.listen(54399, "127.0.0.1", r));

const results = [], check = (name, ok, note = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  -> " + note}`); };
const codeFor = (to) => /\b(\d{6})\b/.exec(emails.filter((e) => [e.to].flat().includes(to)).at(-1)?.subject ?? "")?.[1];
const user = (e) => users.find((u) => u.email === e), profile = (e) => db.profiles.find((r) => r.id === user(e)?.id);
const browser = await chromium.launch({ channel: "msedge" });
let ip = 1;
async function fresh() {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block", bypassCSP: true, extraHTTPHeaders: {} });
  await ctx.route(APP + "/api/**", ((mine) => (r) => r.continue({ headers: { ...r.request().headers(), "x-forwarded-for": mine } }))(`10.0.0.${ip++}`));
  const page = await ctx.newPage(); page.setDefaultTimeout(12000); return { ctx, page };
}
const toDash = (page) => page.waitForURL(/\/dashboard/, { timeout: 15000 }).then(() => true, () => false);
async function join(page, email, pw, path = "/login?join=CN-JOIN-TEST") {
  await page.goto(APP + path);
  await page.getByLabel("First Name").fill("Jo"); await page.getByLabel("Last Name").fill("Crew");
  await page.getByLabel("Work Email").fill(email); await page.getByLabel("Password", { exact: true }).fill(pw);
  await page.getByRole("button", { name: "Join Workspace" }).click();
}
async function signIn(page, email, pw) {
  await page.goto(APP + "/login"); await page.getByLabel("Email").fill(email); await page.getByLabel("Password", { exact: true }).fill(pw);
  await page.getByRole("button", { name: "Sign In" }).last().click();
}
const enter = async (page, code) => { await page.getByLabel("Code", { exact: true }).fill(code); await page.getByRole("button", { name: "Confirm" }).click(); };

const flows = {
  async create() {
    const { page, ctx } = await fresh(), e = "owner@signup.test";
    await page.goto(APP + "/onboarding");
    await page.getByRole("button", { name: /Create a Team/ }).click();
    await page.getByRole("button", { name: /Canada/ }).first().click();
    await page.getByRole("button", { name: /Continue|Next/ }).click();
    await page.locator("input").first().fill("New Build Co");
    await page.getByRole("button", { name: /Continue|Next/ }).click();
    await page.getByLabel("First Name").fill("Olive"); await page.getByLabel("Work Email").fill(e); await page.getByLabel("Password *").fill("password-1");
    await page.getByRole("button", { name: "Create Account" }).click();
    await page.getByText("Check your email").waitFor();
    await page.screenshot({ path: `${OUT}/code.png` });
    check("create: nothing exists until the code is entered", !user(e).confirmed && db.profiles.length === 0 && db.companies.length === 1);
    check("create: a code was emailed to the address", !!codeFor(e));
    await enter(page, "000000");
    check("create: a wrong code is refused", await page.getByText(/isn't right or has expired/).waitFor().then(() => true, () => false) && !profile(e));
    await enter(page, codeFor(e));
    check("create: the right code opens the dashboard", await toDash(page), page.url());
    const co = db.companies.find((c) => c.name === "New Build Co");
    check("create: one company, with this person as Admin", db.companies.filter((c) => c.name === "New Build Co").length === 1 && profile(e)?.role === "Admin" && profile(e)?.company_id === co?.id && co?.currency === "CAD");
    await ctx.close();
  },
  async join() {
    const { page, ctx } = await fresh(), e = "worker@signup.test";
    await join(page, e, "password-1"); await page.getByText("Check your email").waitFor();
    check("join: not on the crew before confirming", !profile(e));
    await enter(page, codeFor(e));
    check("join: the code opens the dashboard", await toDash(page), page.url());
    check("join: added as a Worker to the right company", profile(e)?.role === "Worker" && profile(e)?.company_id === CO);
    await ctx.close();
  },
  async badInvite() {
    const { page, ctx } = await fresh(), e = "bad@signup.test";
    await join(page, e, "password-1", "/login?join=CN-NOPE-NOPE");
    check("join: a wrong invite code creates no login", await page.getByText("Invalid invite code.").waitFor().then(() => true, () => false) && !user(e));
    await ctx.close();
  },
  async later() {
    const a = await fresh(), e = "later@signup.test";
    await join(a.page, e, "password-1"); await a.page.getByText("Check your email").waitFor(); await a.ctx.close();
    const old = codeFor(e), { page, ctx } = await fresh();
    await signIn(page, e, "wrong-password");
    check("sign in: a wrong password says so and sends no code", await page.getByText("Invalid login credentials").waitFor().then(() => true, () => false) && codeFor(e) === old);
    await signIn(page, e, "password-1"); await page.getByText("Check your email").waitFor();
    check("sign in before confirming: sends a new code", codeFor(e) !== old);
    await enter(page, codeFor(e));
    check("sign in before confirming: finishes the sign-up", await toDash(page) && profile(e)?.company_id === CO, page.url());
    await ctx.close();
  },
  async squatter() {
    const a = await fresh(), e = "real@signup.test";
    await join(a.page, e, "attacker-pass"); await a.page.getByText("Check your email").waitFor(); await a.ctx.close();
    const { page, ctx } = await fresh();
    await join(page, e, "real-owner-pass"); await page.getByText("Check your email").waitFor(); await enter(page, codeFor(e));
    check("squatter: the real owner can still sign up", await toDash(page), page.url());
    check("squatter: the first person's password stopped working", user(e).password === "real-owner-pass"); await ctx.close();
    const c = await fresh(); await join(c.page, e, "attacker-pass2");
    check("taken: a confirmed address can't be signed up again", await c.page.getByText(/already exists/).waitFor().then(() => true, () => false) && user(e).password === "real-owner-pass"); await c.ctx.close();
  },
  async interrupted() {
    const e = "stuck@signup.test", { page, ctx } = await fresh();
    await join(page, e, "password-1"); await page.getByText("Check your email").waitFor();
    await page.route("**/api/complete-signup", (r) => r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"test failure"}' }));
    await enter(page, codeFor(e)); await page.getByText("test failure").waitFor();
    check("interrupted: an error is shown, not a blank app", !profile(e));
    await page.unroute("**/api/complete-signup");
    await page.goto(APP + "/dashboard"); await page.waitForTimeout(3500);
    check("interrupted: opening the app later finishes the sign-up", profile(e)?.company_id === CO && /dashboard/.test(page.url()), page.url());
    await ctx.close();
  },
};
// Side by side: each uses its own address and browser
await flows.create().catch((x) => check("create", false, x.message.slice(0, 200)));
await Promise.all(Object.entries(flows).filter(([k]) => k !== "create").map(([k, f]) => f().catch((x) => check(k, false, x.message.slice(0, 200)))));
const api = (p, body, h = {}) => fetch(APP + p, { method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": "10.9.9.9", ...h }, body: JSON.stringify(body) });
check("api: finishing a sign-up needs a signed-in person", (await api("/api/complete-signup", { kind: "create", firstName: "x", companyName: "x" })).status === 401);
const spam = []; for (let i = 0; i < 8; i++) spam.push((await api("/api/join", { inviteCode: "CN-JOIN-TEST", firstName: "x", email: "spam@signup.test", password: "password-1" })).status);
check("api: one address can't be flooded with codes", spam.filter((s) => s === 200).length === 6 && spam.at(-1) === 429, spam.join());
await browser.close(); server.close();
console.log(`\n${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
