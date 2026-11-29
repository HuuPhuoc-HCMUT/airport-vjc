import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { api, PUBLIC } from "./api";
import { inContext, type Ctx, type SessionUser } from "./session";
import { execute, select } from "./sql";

process.env.TZ ??= "Asia/Ho_Chi_Minh"; // CSV "HH:MM" and audit text use local time: pin it to the airport, not to the host

const TTL_MS = 12 * 3600_000;
const MAX_BODY = 1_000_000;
// The web app may live on another site (Firebase Hosting) than this API (Render): list its origins, comma separated.
const ORIGINS = new Set((process.env.TURNSYNC_ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean));
const sha = (t: string) => createHash("sha256").update(t).digest("hex"); // only the hash is stored, so a database leak gives no usable tokens

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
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
  if (!token) return null;
  const [u] = await select<SessionUser & { active: boolean }>(
    "SELECT u.id, u.username, u.kind, u.role, u.active FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash=$1 AND s.expires_at > $2",
    [sha(token), Date.now()]);
  return u?.active ? { id: u.id, username: u.username, kind: u.kind, role: u.role } : null;
}

// POST /api/<name> with {"args":[…]} and "Authorization: Bearer <token>" → {"result":…} (+ "token" after login/logout) or {"error":"…"}.
// A bearer token instead of a cookie: it works across sites (Safari blocks third-party cookies) and cannot be sent by another site (no CSRF).
export async function handle(req: IncomingMessage, res: ServerResponse, name: string) {
  const origin = req.headers.origin;
  if (origin && ORIGINS.has(origin)) {
    res.setHeader("access-control-allow-origin", origin);
    res.setHeader("vary", "Origin");
    res.setHeader("access-control-allow-headers", "content-type, authorization");
    res.setHeader("access-control-allow-methods", "POST");
    res.setHeader("access-control-max-age", "600");
  }
  if (req.method === "OPTIONS") { res.writeHead(204).end(); return; }
  try {
    if (req.method !== "POST" || !req.headers["content-type"]?.startsWith("application/json")) return json(res, 415, { error: "POST JSON only." });
    if (!Object.hasOwn(api, name)) return json(res, 404, { error: "Unknown call." });
    const token = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization ?? "")?.[1];
    const user = await userOf(token);
    if (!user && !PUBLIC.has(name as keyof typeof api)) return json(res, 401, { error: "Please sign in." });

    const body = JSON.parse((await readBody(req)) || "{}");
    const ctx: Ctx = { user };
    const call = (api as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[name];
    const result = await inContext(ctx, () => call(...(Array.isArray(body.args) ? body.args : [])));

    if (ctx.user === user) return json(res, 200, { result: result ?? null });
    // login or logout: drop the old token, hand out a fresh one (expired rows are cleaned up here too)
    await execute("DELETE FROM sessions WHERE token_hash=$1 OR expires_at < $2", [sha(token ?? ""), Date.now()]);
    let fresh: string | null = null;
    if (ctx.user) {
      fresh = randomBytes(32).toString("hex");
      await execute("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1,$2,$3)", [sha(fresh), ctx.user.id, Date.now() + TTL_MS]);
    }
    json(res, 200, { result: result ?? null, token: fresh });
  } catch (e) {
    json(res, 400, { error: e instanceof Error ? e.message : String(e) });
  }
}
