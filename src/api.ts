import type { api as serverApi } from "../server/api";

type Api = typeof serverApi;
type Client = { [K in keyof Api]: (...a: Parameters<Api[K]>) => Promise<Awaited<ReturnType<Api[K]>>> };

// Fired when the server says the session is gone (expired, account disabled): App returns to the sign-in page.
export const onSignedOut = { fn: () => {} };

// The browser's only link to the data: every call is POST /api/<name>. Rejects with the error text (a plain string), as the old Tauri calls did.
export const api = new Proxy({}, {
  get: (_, name: string) => async (...args: unknown[]) => {
    const res = await fetch(`/api/${name}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ args }) });
    const body = await res.json().catch(() => ({ error: `Server error ${res.status}` }));
    if (res.status === 401 && name !== "me") onSignedOut.fn();
    if (!res.ok) throw body.error as string;
    return body.result;
  },
}) as Client;
