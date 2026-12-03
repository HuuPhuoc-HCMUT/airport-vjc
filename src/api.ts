import type { api as serverApi } from "../server/api";
import type { SessionUser } from "../server/session";
import { isGuest } from "./logic.ts";

type Api = typeof serverApi;
type Client = { [K in keyof Api]: (...a: Parameters<Api[K]>) => Promise<Awaited<ReturnType<Api[K]>>> };
export const onSignedOut = { fn: () => {} };
const BASE = import.meta.env?.VITE_API_URL ?? "";
const KEY = "ts_token";
const SESSIONS = "ts_demo_sessions";
type SavedSession = { token: string; user: SessionUser };
let sessionRevision = 0;

// Keep each tab's active account independent. Migrate an existing sign-in once.
const previousToken = localStorage.getItem(KEY);
if (!sessionStorage.getItem(KEY) && previousToken) sessionStorage.setItem(KEY, previousToken);
if (previousToken) localStorage.removeItem(KEY);

export const activeToken = () => sessionStorage.getItem(KEY);
function setToken(token: string | null) {
  if (token) sessionStorage.setItem(KEY, token); else sessionStorage.removeItem(KEY);
}
function readSessions(): SavedSession[] {
  try {
    const entries: unknown = JSON.parse(sessionStorage.getItem(SESSIONS) ?? "[]");
    if (!Array.isArray(entries)) return [];
    return entries.filter((entry): entry is SavedSession => Boolean(entry && typeof entry === "object" && /^[a-f0-9]{64}$/.test(entry.token) && entry.user && typeof entry.user.id === "number" && typeof entry.user.username === "string"));
  } catch { return []; }
}
function writeSessions(sessions: SavedSession[]) { sessionStorage.setItem(SESSIONS, JSON.stringify(sessions)); }
export function savedAccounts(): SessionUser[] { return readSessions().map((session) => session.user); }
export function rememberCurrent(user: SessionUser) {
  const token = activeToken();
  if (!token || isGuest(user.username)) return;
  writeSessions([...readSessions().filter((s) => s.user.id !== user.id), { token, user }]);
}
async function request(name: string, args: unknown[], token: string | null) {
  const res = await fetch(`${BASE}/api/${name}`, {
    method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ args }),
  });
  const body = await res.json().catch(() => ({ error: `Server error ${res.status}` }));
  return { res, body };
}

// Login without sending the current token: the server then keeps the existing session valid.
export async function addSession(kind: "admin" | "staff", username: string, password: string) {
  const revision = sessionRevision;
  const { res, body } = await request("login", [kind, username, password], null);
  if (!res.ok) throw body.error as string;
  if (!body.result?.ok) return body.result as Awaited<ReturnType<Api["login"]>>;
  if (typeof body.token !== "string") throw new Error("The server did not return a session.");
  if (revision !== sessionRevision) { await request("logout", [], body.token).catch(() => {}); throw new Error("The active session changed. Please try again."); }
  const user = body.result.user as SessionUser;
  const existing = readSessions().find((s) => s.user.id === user.id);
  // An already saved account does not need a second token.
  if (existing) {
    let check: Awaited<ReturnType<typeof request>>;
    try { check = await request("me", [], existing.token); }
    catch (e) { await request("logout", [], body.token).catch(() => {}); throw e; }
    if (revision !== sessionRevision) { await request("logout", [], body.token).catch(() => {}); throw new Error("The active session changed. Please try again."); }
    if (check.res.ok && check.body.result?.id === user.id) {
      await request("logout", [], body.token).catch(() => {});
      return body.result as Awaited<ReturnType<Api["login"]>>;
    }
  }
  writeSessions([...readSessions().filter((s) => s.user.id !== user.id), { token: body.token, user }]);
  return body.result as Awaited<ReturnType<Api["login"]>>;
}

// Validate the server session before making it active; saved metadata never grants access.
export async function activateSession(userId: number): Promise<SessionUser> {
  const revision = sessionRevision;
  const saved = readSessions().find((s) => s.user.id === userId);
  if (!saved) throw new Error("Account is no longer available. Add it again.");
  const { res, body } = await request("me", [], saved.token);
  if (!res.ok) throw body.error as string;
  if (revision !== sessionRevision) throw new Error("The active session changed. Please try again.");
  if (!body.result || body.result.id !== userId) {
    writeSessions(readSessions().filter((s) => s.token !== saved.token));
    throw new Error("This session has expired or the account is disabled. Sign in again.");
  }
  const user = body.result as SessionUser;
  sessionRevision++;
  setToken(saved.token);
  rememberCurrent(user);
  return user;
}

// Sign-out revokes all accounts added in this tab, including the active one.
export async function signOutAll() {
  sessionRevision++;
  const tokens = new Set(readSessions().map((s) => s.token));
  const active = activeToken(); if (active) tokens.add(active);
  setToken(null); sessionStorage.removeItem(SESSIONS);
  await Promise.allSettled([...tokens].map((token) => request("logout", [], token)));
}

export const api = new Proxy({}, {
  get: (_, name: string) => async (...args: unknown[]) => {
    const token = activeToken();
    const { res, body } = await request(name, args, token);
    // An old request must not replace or clear a newly selected account.
    if (activeToken() === token) {
      if ("token" in body) setToken(body.token || null);
      if (res.status === 401) { setToken(null); if (name !== "me") onSignedOut.fn(); }
    }
    if (!res.ok) throw body.error as string;
    return body.result;
  },
}) as Client;
