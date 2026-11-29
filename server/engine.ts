import { MANAGED_MIN, MIN, allocate, managedWindows, predictTobt, simulateTsat, tobtAction } from "../src/logic";
import { assign, ensurePool, listAssignments, listResources, sendTobt, type Flight } from "./db";

let busy = false; // refresh ticks must not overlap, or one change would be sent twice

export async function publishTobt(f: Flight, tobt: number, source: "auto" | "confirmed", now = Date.now()) {
  const { tsat, slotLost } = simulateTsat(f.tobt, tobt, now);
  await sendTobt(f, tobt, tsat, slotLost, source, now);
}

// Allocate staff and equipment to every managed flight that has none yet (earliest first).
async function ensureAssignments(flights: Flight[], now: number) {
  await ensurePool();
  const [resources, bookings] = await Promise.all([listResources(), listAssignments()]);
  const win = managedWindows(flights, now);
  const have = new Set(bookings.map((b) => b.flight_id));
  const todo = flights.filter((f) => win.has(f.id) && !have.has(f.id)).sort((a, b) => win.get(a.id)!.start - win.get(b.id)!.start);
  for (const f of todo) {
    const { picks } = allocate(f.id, resources, bookings, win); // shortage is not stored; shortcut: surface it in Control if the pool is ever undersized
    await assign(f.id, picks);
    bookings.push(...picks.map((resource_id) => ({ flight_id: f.id, resource_id })));
  }
}

// FR7 + FR4: recompute TOBT for every live flight (small changes are sent at once, big ones wait for Confirm on
// Turnaround Control) and make sure each live flight has resources. Returns true when a TOBT was sent.
export async function runEngine(flights: Flight[], now: number): Promise<boolean> {
  if (busy) return false;
  busy = true;
  try {
    let sent = false;
    for (const f of flights) {
      if (f.off_block != null || (f.on_block == null && f.std - now > MANAGED_MIN * MIN)) continue;
      const p = predictTobt(f, now);
      if (tobtAction(f.tobt, p) === "auto") { await publishTobt(f, p, "auto", now); sent = true; }
    }
    await ensureAssignments(flights, now);
    return sent;
  } finally { busy = false; }
}
