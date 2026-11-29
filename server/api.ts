import {
  DELAY_CODES, DELAY_THRESHOLD_MIN, MASS, MIN, TASKS, calcLoadsheet, delayReport, findConflicts, managedWindows, parseScheduleCsv, planReassign, predictTobt,
  worstOverrun, type Role,
} from "../src/logic";
import * as db from "./db";
import { publishTobt, runEngine } from "./engine";
import { seedDemo } from "./seed";
import { asSystem, ctx } from "./session";

// The browser's only door to the data. Each entry validates its arguments (they come from the network), loads what it
// needs by id (never trusts a flight object from the client) and relies on db.ts for the role check and audit row.
// Times are taken here from the server clock, so tablets with a wrong clock cannot write wrong timestamps.

const int = (x: unknown) => { if (!Number.isInteger(x)) throw new Error("Invalid request."); return x as number; };
const str = (x: unknown, max = 128) => { if (typeof x !== "string" || x.length > max) throw new Error("Invalid request."); return x; };
const num = (x: unknown) => (typeof x === "number" ? x : NaN); // null/"" must fail the loadsheet checks, not become 0
const taskKey = (x: unknown) => { if (!TASKS.some((t) => t.key === x)) throw new Error("Unknown task."); return x as string; };

async function flight(id: unknown) {
  const f = (await db.listFlights()).find((x) => x.id === int(id));
  if (!f) throw new Error("Flight not found.");
  return f;
}

let seeded: Promise<void> | null = null; // an empty database gets the demo flights once, at the first staff poll
const seedOnce = () => (seeded ??= asSystem(async () => { if (!(await db.listFlights()).length) await seedDemo(); }).catch((e) => { seeded = null; throw e; }));

export const api = {
  // ---- session ----
  me: async () => ctx().user,
  countUsers: db.countUsers,
  async login(kind: "admin" | "staff", username: string, password: string) {
    const r = await db.login(kind === "admin" ? "admin" : "staff", str(username), str(password));
    if (r.ok) ctx().user = r.user; // http.ts turns this into a fresh session cookie
    return r;
  },
  logout: async () => { ctx().user = null; },
  createFirstAdmin: async (username: string, password: string) => db.createFirstAdmin(str(username), str(password)),

  // ---- live data (one call per refresh tick; the TOBT engine runs here, once for everybody) ----
  async poll() {
    if (ctx().user?.kind !== "staff") throw new Error("Staff only.");
    await seedOnce();
    const now = Date.now();
    let flights = await db.listFlights();
    if (await runEngine(flights, now)) flights = await db.listFlights();
    return { flights, now };
  },
  timeline: async (flightId: number) => db.flightTimeline(int(flightId)),
  async resources() { return { resources: await db.listResources(), bookings: await db.listAssignments() }; },

  // ---- Ramp ----
  async setOnBlock(flightId: number) { await db.setOnBlock(await flight(flightId), Date.now()); },
  async startTask(flightId: number, task: string) { await db.startTask(await flight(flightId), taskKey(task), Date.now()); },
  async finishTask(flightId: number, task: string) { await db.finishTask(await flight(flightId), taskKey(task), Date.now()); },
  // A departure more than 15 min after STD must carry an IATA delay code.
  async recordDeparture(flightId: number, code?: string) {
    const f = await flight(flightId);
    const at = Date.now();
    if (at - f.std <= DELAY_THRESHOLD_MIN * MIN) return db.recordDeparture(f, at);
    if (!DELAY_CODES.some((c) => c.code === code)) throw new Error("Choose a delay code.");
    await db.recordDeparture(f, at, { code: code!, minutes: Math.round((at - f.std) / MIN), task: worstOverrun(f, at), note: "" });
  },

  // ---- Turnaround Control ----
  async confirmTobt(flightId: number) { const f = await flight(flightId); await publishTobt(f, predictTobt(f, Date.now()), "confirmed"); },
  async reassign() {
    const now = Date.now();
    const flights = await db.listFlights();
    const [resources, bookings] = [await db.listResources(), await db.listAssignments()];
    const win = managedWindows(flights, now);
    const plan = planReassign(findConflicts(bookings, win), resources, bookings, win);
    if (plan.moves.length) {
      const no = (id: number) => flights.find((f) => f.id === id)?.flight_no ?? id;
      await db.reassignAll(plan.moves, [...new Set(plan.moves.map((m) => no(m.flight_id)))].join(", "));
    }
    return { moved: plan.moves.length, unresolved: plan.unresolved.length };
  },

  // ---- Load Control and Captain ----
  async sendLoadsheet(flightId: number, v: { adult: number; child: number; infant: number; bags: number; bag_kg: number | null; fuel_kg: number }, notoc: string) {
    const f = await flight(flightId);
    const bags = num(v.bags);
    const figures = { adult: num(v.adult), child: num(v.child), infant: num(v.infant), bags, bag_kg: v.bag_kg == null ? bags * MASS.bag : num(v.bag_kg), fuel_kg: num(v.fuel_kg) };
    const calc = calcLoadsheet(figures);
    if (!calc.ok) throw new Error(calc.issues.join("; "));
    if (!str(notoc, 500).trim()) throw new Error("NOTOC is required.");
    await db.sendLoadsheet(f, JSON.stringify(figures), calc.zfw, calc.tow, notoc.trim());
  },
  listLoadsheets: async (flightId: number) => db.listLoadsheets(int(flightId)),
  loadsheetValid: async (flightId: number) => db.loadsheetValid(await flight(flightId)),
  // Signs only the loadsheet the captain was looking at: a newer version sent meanwhile must be reviewed first.
  async signLoadsheet(flightId: number, loadsheetId: number) {
    const f = await flight(flightId);
    if (!f.loadsheet || f.loadsheet.id !== int(loadsheetId)) throw new Error("This loadsheet was replaced by a newer version. Review the new one.");
    await db.signLoadsheet(f, f.loadsheet);
  },

  // ---- OCC ----
  async importCsv(text: string) {
    const { rows, errors } = parseScheduleCsv(str(text, 1_000_000));
    const added = rows.length ? await db.importFlights(rows) : 0;
    return { added, existing: rows.length - added, errors };
  },
  async updateFlight(flightId: number, eta: number, stand: string) {
    const f = await flight(flightId);
    const st = str(stand, 8).trim();
    if (!st) throw new Error("Stand is empty.");
    if (f.off_block != null || (f.on_block != null && int(eta) !== f.eta)) throw new Error("This flight can no longer be edited.");
    await db.updateFlight(f, int(eta), st);
  },
  async resetDemo() { await db.clearFlights(); await asSystem(seedDemo); },
  acdmLog: db.listAcdmLog,
  messages: db.listMessages,
  async delayReport() { return delayReport(await db.listDelays()); },

  // ---- Admin ----
  listUsers: db.listUsers,
  createUser: async (username: string, password: string, kind: "admin" | "staff", role: Role | null) =>
    db.createUser(str(username), str(password), kind === "admin" ? "admin" : "staff", role),
  async setUserActive(userId: number, active: boolean) {
    const u = (await db.listUsers()).find((x) => x.id === int(userId));
    if (!u) throw new Error("User not found.");
    await db.setUserActive(u, active === true);
  },
  audit: (limit = 300) => db.listAudit(Math.min(int(limit), 500)),
  stats: db.systemStats,
};

// Reachable without a session; everything else needs one (http.ts).
export const PUBLIC = new Set<keyof typeof api>(["me", "login", "logout", "countUsers", "createFirstAdmin"]);
