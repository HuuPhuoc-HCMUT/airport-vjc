import { AsyncLocalStorage } from "node:async_hooks";
import { can, type Action, type Role } from "../src/logic";

export type SessionUser = { id: number; username: string; kind: "admin" | "staff"; role: Role | null };

// One store per request: the signed-in user (login/logout replace it) or `system` for the app's own writes (seed, engine).
export type Ctx = { user: SessionUser | null; system?: boolean };
const als = new AsyncLocalStorage<Ctx>();
export const inContext = <T>(ctx: Ctx, fn: () => Promise<T>) => als.run(ctx, fn);
export const ctx = (): Ctx => als.getStore() ?? { user: null };

// Called at the top of every data-layer write. Returns the actor name (the username) for the audit log.
export function requireRole(action: Action): string {
  const { user, system } = ctx();
  if (system) return "system";
  const key = user?.kind === "admin" ? "Admin" : user?.role;
  if (!user || !key || !can(key, action)) throw new Error(`${user?.username ?? "Nobody"} is not allowed to ${action.replace("_", " ")}.`);
  return user.username;
}

export const asSystem = <T>(fn: () => Promise<T>) => als.run({ user: null, system: true }, fn);
