import { test } from "node:test";
import assert from "node:assert/strict";

test("account switching preserves and validates independent sessions", async () => {
  class MemoryStorage {
    private items = new Map<string, string>();
    getItem(key: string) { return this.items.get(key) ?? null; }
    setItem(key: string, value: string) { this.items.set(key, String(value)); }
    removeItem(key: string) { this.items.delete(key); }
  }
  const local = new MemoryStorage(), tab = new MemoryStorage();
  Object.defineProperty(globalThis, "localStorage", { value: local, configurable: true });
  Object.defineProperty(globalThis, "sessionStorage", { value: tab, configurable: true });
  const admin = { id: 1, username: "admin", kind: "admin", role: null };
  const staff = { id: 2, username: "staff", kind: "staff", role: "Ramp" };
  const a = "a".repeat(64), b = "b".repeat(64), c = "c".repeat(64), d = "d".repeat(64);
  const sessions = new Map<string, typeof admin | typeof staff>([[a, admin]]);
  local.setItem("ts_token", a);
  let nextToken = b;
  let delayedPoll: ((response: Response) => void) | undefined;
  let delayedLogin: ((response: Response) => void) | undefined;
  let delayLogin = false;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const endpoint = String(input).split("/").pop();
    const token = new Headers(init?.headers).get("authorization")?.replace("Bearer ", "");
    if (endpoint === "login") {
      assert.equal(token, undefined, "adding an account must not invalidate the active session");
      const args = JSON.parse(String(init?.body)).args;
      const user = args[1] === "admin" ? admin : staff;
      const fresh = nextToken;
      sessions.set(fresh, user);
      if (delayLogin) return await new Promise<Response>((resolve) => { delayedLogin = resolve; });
      return json({ result: { ok: true, user }, token: fresh });
    }
    if (endpoint === "me") return json({ result: sessions.get(token ?? "") ?? null });
    if (endpoint === "logout") { sessions.delete(token ?? ""); return json({ result: null, token: null }); }
    if (endpoint === "poll") return await new Promise<Response>((resolve) => { delayedPoll = resolve; });
    throw new Error(`Unexpected endpoint ${endpoint}`);
  }) as typeof fetch;

  const client = await import("./api.ts");
  assert.equal(local.getItem("ts_token"), null);
  assert.equal(client.activeToken(), a);
  client.rememberCurrent(admin as never);
  await client.addSession("staff", "staff", "password");
  assert.equal(client.activeToken(), a);
  assert.equal(sessions.has(a), true);
  await client.activateSession(staff.id);
  assert.equal(client.activeToken(), b);
  assert.equal(client.savedAccounts().length, 2);

  let signedOut = false;
  client.onSignedOut.fn = () => { signedOut = true; };
  const pending = client.api.poll().catch(() => undefined);
  await client.activateSession(admin.id);
  delayedPoll!(json({ error: "Please sign in." }, 401));
  await pending;
  assert.equal(client.activeToken(), a);
  assert.equal(signedOut, false);

  sessions.delete(b);
  await assert.rejects(client.activateSession(staff.id), /expired/);
  assert.equal(client.activeToken(), a);
  assert.equal(client.savedAccounts().length, 1);
  nextToken = c;
  await client.addSession("admin", "admin", "password");
  assert.equal(sessions.has(a), true);
  assert.equal(sessions.has(c), false);
  await client.signOutAll();
  assert.equal(sessions.has(a), false);
  assert.equal(client.activeToken(), null);
  assert.equal(client.savedAccounts().length, 0);

  nextToken = d; delayLogin = true;
  const adding = client.addSession("staff", "staff", "password");
  await client.signOutAll();
  delayedLogin!(json({ result: { ok: true, user: staff }, token: d }));
  await assert.rejects(adding, /session changed/);
  assert.equal(sessions.has(d), false);
  assert.equal(client.savedAccounts().length, 0);
});
