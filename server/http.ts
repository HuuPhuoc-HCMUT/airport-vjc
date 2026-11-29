import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { TLSSocket } from "node:tls";
import { api, PUBLIC } from "./api";
import { inContext, type Ctx, type SessionUser } from "./session";
import { select } from "./sql";

process.env.TZ ??= "Asia/Ho_Chi_Minh"; // CSV "HH:MM" and audit text use local time: pin it to the airport, not to the host

const COOKIE = "ts_session";
const TTL_MS = 12 * 3600_000;
const MAX_BODY = 1_000_000;
// shortcut: sessions live in memory, so a server restart signs everybody out and two instances cannot share them; move to a sessions table before scaling out.
const sessions = new Map<string, { id: number; exp: number }>();

const json = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...headers });
  res.end(JSON.stringify(body));
};

async function readBody(req: IncomingMessage) {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    if ((size += c.length) > MAX_BODY) throw new Error("Request too large.");
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString("utf8");
}

// Every request re-reads the account, so a disabled user or a changed role takes effect at once.
async function userOf(token?: string): Promise<SessionUser | null> {
  const s = token ? sessions.get(token) : undefined;
  if (!s || s.exp < Date.now()) return null;
  const [u] = await select<SessionUser & { active: boolean }>("SELECT id, username, kind, role, active FROM users WHERE id=$1", [s.id]);
  return u?.active ? { id: u.id, username: u.username, kind: u.kind, role: u.role } : null;
}

// POST /api/<name> with {"args":[…]} → {"result":…} or {"error":"…"}. CSRF: the cookie is SameSite=Strict and only a JSON body is accepted.
export async function handle(req: IncomingMessage, res: ServerResponse, name: string) {
  try {
    if (req.method !== "POST" || !req.headers["content-type"]?.startsWith("application/json")) return json(res, 415, { error: "POST JSON only." });
    if (!Object.hasOwn(api, name)) return json(res, 404, { error: "Unknown call." });
    const token = new RegExp(`(?:^|; )${COOKIE}=([0-9a-f]{64})`).exec(req.headers.cookie ?? "")?.[1];
    const user = await userOf(token);
    const cookie = (v: string, age: number) =>
      `${COOKIE}=${v}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${req.headers["x-forwarded-proto"] === "https" || (req.socket as TLSSocket).encrypted ? "; Secure" : ""}`;
    if (!user && !PUBLIC.has(name as keyof typeof api)) return json(res, 401, { error: "Please sign in." }, token ? { "set-cookie": cookie("", 0) } : {});

    const body = JSON.parse((await readBody(req)) || "{}");
    const ctx: Ctx = { user };
    const call = (api as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[name];
    const result = await inContext(ctx, () => call(...(Array.isArray(body.args) ? body.args : [])));

    const headers: Record<string, string> = {};
    if (ctx.user !== user) { // login or logout: always a fresh token
      if (token) sessions.delete(token);
      if (ctx.user) {
        const t = randomBytes(32).toString("hex");
        sessions.set(t, { id: ctx.user.id, exp: Date.now() + TTL_MS });
        headers["set-cookie"] = cookie(t, TTL_MS / 1000);
      } else headers["set-cookie"] = cookie("", 0);
    }
    json(res, 200, { result: result ?? null }, headers);
  } catch (e) {
    json(res, 400, { error: e instanceof Error ? e.message : String(e) });
  }
}
