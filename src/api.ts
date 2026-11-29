import type { api as serverApi } from "../server/api";

type Api = typeof serverApi;
type Client = { [K in keyof Api]: (...a: Parameters<Api[K]>) => Promise<Awaited<ReturnType<Api[K]>>> };

// Fired when the server says the session is gone (expired, account disabled): App returns to the sign-in page.
export const onSignedOut = { fn: () => {} };

// Empty in dev and when the server also serves the page; set VITE_API_URL at build time when the API is on another site.
const BASE = import.meta.env.VITE_API_URL ?? "";
const KEY = "ts_token";

// The browser's only link to the data: every call is POST /api/<name>. Rejects with the error text (a plain string), as the old Tauri calls did.
export const api = new Proxy({}, {
  get: (_, name: string) => async (...args: unknown[]) => {
    const token = localStorage.getItem(KEY);
    const res = await fetch(`${BASE}/api/${name}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ args }),
    });
    const body = await res.json().catch(() => ({ error: `Server error ${res.status}` }));
    if ("token" in body) body.token ? localStorage.setItem(KEY, body.token) : localStorage.removeItem(KEY); // after login / logout
    if (res.status === 401) { localStorage.removeItem(KEY); if (name !== "me") onSignedOut.fn(); }
    if (!res.ok) throw body.error as string;
    return body.result;
  },
}) as Client;
