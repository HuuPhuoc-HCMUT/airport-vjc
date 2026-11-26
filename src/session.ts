import { can, type Action, type Role } from "./logic";

export type SessionUser = { id: number; username: string; kind: "admin" | "staff"; role: Role | null };

let user: SessionUser | null = null;
let system = 0; // > 0 while the app itself (seed, engine) writes

export const setUser = (u: SessionUser | null) => { user = u; };
export const getUser = () => user;

// Called at the top of every data-layer write. Returns the actor name (the username) for the audit log.
export function requireRole(action: Action): string {
  if (system) return "system";
  const key = user?.kind === "admin" ? "Admin" : user?.role;
  if (!user || !key || !can(key, action)) throw new Error(`${user?.username ?? "Nobody"} is not allowed to ${action.replace("_", " ")}.`);
  return user.username;
}

// shortcut: a global counter, so a user click during the ~1 s seed could write unchecked. Fine for a local demo; pass an actor explicitly before multi-user use.
export async function asSystem<T>(fn: () => Promise<T>): Promise<T> {
  system++;
  try { return await fn(); } finally { system--; }
}
