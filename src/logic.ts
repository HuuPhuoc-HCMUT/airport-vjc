// All TurnSync business rules live here as pure functions (no DB, no UI) so they can be tested with `node --test`.
// Times are epoch milliseconds.

export const MIN = 60_000;
export const STANDARD_MIN = 30; // A321 turnaround standard, VJGS-ĐH-SOP-001 (report §5.2)

export type Task = { key: string; label: string; team: string; start: number; end: number }; // offsets in minutes from on-block

// Windows from report Table 4.1, stretched so the last task ends at the 30-minute A321 standard.
export const TASKS: Task[] = [
  { key: "chocks_gpu", label: "Chocks & GPU", team: "Ramp", start: 1, end: 3 },
  { key: "deboarding", label: "Deboarding", team: "Gate", start: 2, end: 10 },
  { key: "bag_unload", label: "Baggage unload", team: "Baggage", start: 3, end: 12 },
  { key: "refuel", label: "Refuelling", team: "Fuel", start: 5, end: 20 },
  { key: "water_waste", label: "Water & waste", team: "Servicing", start: 8, end: 15 },
  { key: "catering", label: "Catering", team: "Catering", start: 9, end: 17 },
  { key: "cleaning", label: "Cabin cleaning", team: "Cleaning", start: 10, end: 18 },
  { key: "bag_load", label: "Baggage loading", team: "Baggage", start: 12, end: 20 },
  { key: "boarding", label: "Boarding", team: "Gate", start: 15, end: 25 },
  { key: "final_checks", label: "Final checks & doors", team: "Ramp", start: 25, end: 28 },
  { key: "pushback_prep", label: "Equipment removal", team: "Ramp", start: 28, end: 30 },
];

export type Milestone = { started_at: number | null; finished_at: number | null };
export type TaskState = "pending" | "running" | "done" | "late";

// late = past the planned end and not finished (drives the FR3 colour alerts)
export function taskState(task: Task, onBlock: number | null, now: number, m?: Milestone): TaskState {
  if (m?.finished_at != null) return "done";
  if (onBlock != null && now > onBlock + task.end * MIN) return "late";
  return m?.started_at != null ? "running" : "pending";
}

export type FlightRow = {
  flight_no: string; route: string; reg: string; ac_type: string; stand: string;
  sta: number; std: number; pax_adult: number; pax_child: number; pax_infant: number; bags: number;
};
export type CsvResult = { rows: FlightRow[]; errors: string[] };

const REQUIRED = ["flight_no", "route", "reg", "stand", "sta", "std"];
const NUMERIC = ["pax_adult", "pax_child", "pax_infant", "bags"] as const;

function hhmmToMs(v: string, day: Date): number | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(v);
  return m ? new Date(day.getFullYear(), day.getMonth(), day.getDate(), +m[1], +m[2]).getTime() : null;
}

// FR1 trust boundary: the schedule CSV is untrusted input. Times are HH:MM local on `day`.
// shortcut: no quoted fields or commas inside values, switch to a CSV library if OCC exports need them.
export function parseScheduleCsv(text: string, day: Date = new Date()): CsvResult {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim() !== "");
  const errors: string[] = [];
  if (lines.length === 0) return { rows: [], errors: ["File is empty"] };
  const head = lines[0].split(",").map((h) => h.trim().toLowerCase());
  const missing = REQUIRED.filter((c) => !head.includes(c));
  if (missing.length) return { rows: [], errors: [`Missing column(s): ${missing.join(", ")}`] };

  const rows: FlightRow[] = [];
  const seen = new Set<string>();
  lines.slice(1).forEach((line, i) => {
    const n = i + 2; // line number in the file
    const cell = Object.fromEntries(line.split(",").map((v, j) => [head[j], v.trim()]));
    const bad: string[] = [];
    for (const c of ["flight_no", "route", "reg", "stand"]) if (!cell[c]) bad.push(`${c} is empty`);
    const sta = hhmmToMs(cell.sta ?? "", day);
    const std = hhmmToMs(cell.std ?? "", day);
    if (sta == null) bad.push(`sta "${cell.sta ?? ""}" is not HH:MM`);
    if (std == null) bad.push(`std "${cell.std ?? ""}" is not HH:MM`);
    if (sta != null && std != null && std <= sta) bad.push("std must be after sta");
    const num: Record<string, number> = {};
    for (const c of NUMERIC) {
      const v = cell[c] ?? "0";
      if (!/^\d{1,5}$/.test(v)) bad.push(`${c} "${v}" must be a whole number`);
      else num[c] = +v;
    }
    const key = `${cell.flight_no}|${cell.std}`;
    if (seen.has(key)) bad.push(`duplicate flight ${cell.flight_no} at ${cell.std}`);
    seen.add(key);
    if (bad.length) return errors.push(`Line ${n}: ${bad.join("; ")}`);
    rows.push({
      flight_no: cell.flight_no.toUpperCase(), route: cell.route.toUpperCase(), reg: cell.reg.toUpperCase(),
      ac_type: cell.ac_type || "A321", stand: cell.stand, sta: sta!, std: std!,
      pax_adult: num.pax_adult, pax_child: num.pax_child, pax_infant: num.pax_infant, bags: num.bags,
    });
  });
  return { rows, errors };
}

// FR3/FR4 early warning: a late inbound leaves less than the standard time before departure.
export const windowAtRisk = (eta: number, std: number) => std - eta < STANDARD_MIN * MIN;

export type TurnaroundBriefing = { coordinator: string; date: string; time: string; stand: string; note: string };

export function briefingIssues(draft: TurnaroundBriefing): string[] {
  const issues: string[] = [];
  if (!draft.coordinator.trim() || draft.coordinator.length > 80) issues.push("Coordinator must contain 1 to 80 characters.");
  const date = new Date(`${draft.date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== draft.date) issues.push("Enter a valid briefing date.");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.time)) issues.push("Enter a valid briefing time.");
  if (!draft.stand.trim() || draft.stand.length > 12) issues.push("Stand must contain 1 to 12 characters.");
  if (draft.note.length > 500) issues.push("Notes cannot exceed 500 characters.");
  return issues;
}

type EtaSnapshot = { id: number; flight_no: string; eta: number; off_block: number | null };
export function etaChanges(previous: readonly EtaSnapshot[] | null, current: readonly EtaSnapshot[]) {
  const before = new Map(previous?.map((flight) => [flight.id, flight.eta]));
  return current.flatMap((flight) => {
    const oldEta = before.get(flight.id);
    return flight.off_block == null && oldEta != null && oldEta !== flight.eta
      ? [{ flightId: flight.id, flightNo: flight.flight_no, previous: oldEta, current: flight.eta }]
      : [];
  });
}

// ---- Stage 2: TOBT prediction (FR7), A-CDM/TSAT simulation, delay codes (FR9) ----

export const DEADBAND_MIN = 2;          // TOBT drifts under this are not worth sending
export const CONFIRM_MIN = 5;           // changes over this need Turnaround Control confirmation (report §5.2)
export const TSAT_OFFSET_MIN = 5;       // simulated A-CDM: TSAT = TOBT + 5
export const SLOT_LOSS_MIN = 25;        // extra wait after losing the slot (report §5.5 assumption)
export const AS_IS_LAG_MIN = 7.5;       // midpoint of the 5–10 min manual TOBT lag measured in report §4.5
export const DELAY_THRESHOLD_MIN = 15;  // off-block later than STD + 15 needs a delay code
export const OVERDUE_ASSUMED_MIN = 2;   // shortcut: remaining time of an overdue task is unknown, assume 2 min; replace with per-task history later
const TAIL = ["final_checks", "pushback_prep"]; // can only start once all other work is done

export type TobtInput = { std: number; eta: number; on_block: number | null; milestones: Record<string, Milestone> };

export function turnaroundProgress(milestones: Record<string, Milestone>) {
  return {
    completed: TASKS.filter((task) => milestones[task.key]?.finished_at != null),
    running: TASKS.filter((task) => milestones[task.key]?.started_at != null && milestones[task.key]?.finished_at == null),
    pending: TASKS.filter((task) => milestones[task.key]?.started_at == null && milestones[task.key]?.finished_at == null),
  };
}

// Projects when the last task will end if work continues as planned. Never earlier than STD.
export function projectedEnd(f: TobtInput, now: number): number {
  if (f.on_block == null) return f.eta + STANDARD_MIN * MIN; // inbound: a late ETA squeezes the window
  let gate = f.on_block;
  let last = 0;
  for (const t of TASKS) {
    const m = f.milestones[t.key];
    const dur = (t.end - t.start) * MIN;
    const planEnd = f.on_block + t.end * MIN;
    let end: number;
    if (m?.finished_at != null) end = m.finished_at;
    else if (m?.started_at != null) {
      end = Math.max(planEnd, m.started_at + dur);
      if (end <= now) end = now + OVERDUE_ASSUMED_MIN * MIN;
    } else {
      let start = Math.max(now, f.on_block + t.start * MIN);
      if (TAIL.includes(t.key)) start = Math.max(start, gate);
      end = Math.max(planEnd, start + dur);
    }
    gate = Math.max(gate, end);
    last = Math.max(last, end);
  }
  return last;
}

// Projects when the last task will end if work continues as planned. Never earlier than STD.
export const predictTobt = (f: TobtInput, now: number) => Math.ceil(Math.max(f.std, projectedEnd(f, now)) / MIN) * MIN;

export type TobtAction = "none" | "auto" | "confirm";
export function tobtAction(current: number | null, predicted: number): TobtAction {
  if (current == null) return "auto";
  const d = Math.abs(predicted - current) / MIN;
  return d < DEADBAND_MIN ? "none" : d <= CONFIRM_MIN ? "auto" : "confirm";
}

// Simulated A-CDM portal: a delayed TOBT keeps its slot only if it arrives at least 5 min before the old TOBT.
export function simulateTsat(oldTobt: number | null, newTobt: number, sentAt: number) {
  const slotLost = oldTobt != null && newTobt > oldTobt && sentAt > oldTobt - CONFIRM_MIN * MIN;
  return { slotLost, tsat: newTobt + (TSAT_OFFSET_MIN + (slotLost ? SLOT_LOSS_MIN : 0)) * MIN };
}

// Subset of IATA AHM 730 delay codes; shortcut: verify against the full list before real use.
export const DELAY_CODES = [
  { code: "15", label: "PH Boarding, discrepancies and paging" },
  { code: "18", label: "PB Baggage processing" },
  { code: "31", label: "GD Aircraft and ramp documentation" },
  { code: "32", label: "GL Loading / unloading" },
  { code: "35", label: "GC Aircraft cleaning" },
  { code: "36", label: "GF Fuelling / defuelling" },
  { code: "37", label: "GB Catering" },
  { code: "41", label: "TD Aircraft defects" },
  { code: "71", label: "WO Weather at departure station" },
  { code: "81", label: "AT ATFM en-route demand / capacity" },
  { code: "93", label: "RA Aircraft rotation, late arrival" },
  { code: "99", label: "OT Other" },
];
const TASK_CODE: Record<string, string> = {
  refuel: "36", cleaning: "35", catering: "37", bag_load: "32", bag_unload: "32", boarding: "15",
};

// Task that ran furthest past its planned end (finished late, or still open), or null.
export function worstOverrun(f: { on_block: number | null; milestones: Record<string, Milestone> }, now: number): string | null {
  if (f.on_block == null) return null;
  let worst: string | null = null, max = 0;
  for (const t of TASKS) {
    const over = (f.milestones[t.key]?.finished_at ?? now) - (f.on_block + t.end * MIN);
    if (over > max) { max = over; worst = t.key; }
  }
  return worst;
}

export function suggestDelayCode(f: { sta: number; on_block: number | null; milestones: Record<string, Milestone> }, now: number): string {
  if (f.on_block != null && f.on_block - f.sta > DELAY_THRESHOLD_MIN * MIN) return "93";
  return TASK_CODE[worstOverrun(f, now) ?? ""] ?? "99";
}

export type DelayRow = { iata_code: string; minutes: number; route: string; task: string | null };
type Group = { key: string; flights: number; minutes: number };
export function delayReport(rows: DelayRow[]) {
  const group = (k: (r: DelayRow) => string): Group[] => {
    const g = new Map<string, Group>();
    for (const r of rows) {
      const e = g.get(k(r)) ?? { key: k(r), flights: 0, minutes: 0 };
      e.flights++; e.minutes += r.minutes; g.set(k(r), e);
    }
    return [...g.values()].sort((a, b) => b.minutes - a.minutes);
  };
  return {
    flights: rows.length, minutes: rows.reduce((s, r) => s + r.minutes, 0),
    byCode: group((r) => r.iata_code), byRoute: group((r) => r.route), byTask: group((r) => r.task ?? "none"),
  };
}

// ---- Stage 3: eLoadsheet (FR5) and captain's digital signature (FR6) ----

// Demo constants for an A321, NOT an approved weight manifest. shortcut: no CG/trim calculation, add before any real use.
export const A321 = { dow: 48_500, mzfw: 73_800, mtow: 93_500, seats: 230 };
export const MASS = { adult: 84, child: 35, infant: 10, bag: 15 }; // standard kg

export type LoadFigures = { adult: number; child: number; infant: number; bags: number; bag_kg: number; fuel_kg: number };

export function calcLoadsheet(f: LoadFigures) {
  const issues: string[] = [];
  for (const [k, v] of Object.entries(f))
    if (!Number.isInteger(v) || v < 0 || v > 99_999) issues.push(`${k} must be a whole number from 0 to 99999`);
  const pax_kg = f.adult * MASS.adult + f.child * MASS.child + f.infant * MASS.infant;
  const zfw = A321.dow + pax_kg + f.bag_kg;
  const tow = zfw + f.fuel_kg;
  if (f.adult + f.child > A321.seats) issues.push(`${f.adult + f.child} seated passengers exceed ${A321.seats} seats`);
  if (zfw > A321.mzfw) issues.push(`ZFW ${zfw} kg exceeds MZFW ${A321.mzfw} kg`);
  if (tow > A321.mtow) issues.push(`TOW ${tow} kg exceeds MTOW ${A321.mtow} kg`);
  return { pax_kg, zfw, tow, issues, ok: issues.length === 0 };
}

export async function sha256Hex(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export type SignedDoc = { flight_no: string; version: number; figures: string; zfw: number; tow: number; notoc: string };
// `figures` stays the exact string stored at send time, so the hash can be recomputed byte for byte.
export const signatureHash = (d: SignedDoc, by: string, at: number) =>
  sha256Hex(JSON.stringify([d.flight_no, d.version, d.figures, d.zfw, d.tow, d.notoc, by, at]));

export async function verifySignature(d: SignedDoc & { signed_by: string | null; signed_at: number | null; sig_hash: string | null }) {
  return d.signed_by != null && d.signed_at != null && d.sig_hash === (await signatureHash(d, d.signed_by, d.signed_at));
}

// ---- Stage 4: roles (NFR security), resource conflicts (FR4), IATA messages (FR8) ----

export const ROLES = ["Ramp", "Turnaround Control", "Load Control", "Captain EFB", "OCC"] as const;
export type Role = (typeof ROLES)[number];
export type Action =
  | "milestone" | "departure" | "tobt_confirm" | "reassign"
  | "loadsheet_send" | "loadsheet_sign" | "flight_edit" | "schedule_import" | "reset_demo" | "user_manage";

// Checked in the data layer before every write, so a UI bug cannot let a role do another role's job.
export const PERMS: Record<Role | "Admin", Action[]> = {
  Admin: ["user_manage"],
  Ramp: ["milestone", "departure"],
  "Turnaround Control": ["tobt_confirm", "reassign"],
  "Load Control": ["loadsheet_send"],
  "Captain EFB": ["loadsheet_sign"],
  OCC: ["flight_edit", "schedule_import", "reset_demo"],
};
export const can = (r: Role | "Admin", a: Action) => PERMS[r].includes(a);

export const validUsername = (u: string) => /^[a-z0-9._-]{3,32}$/.test(u);
export const validPassword = (p: string) => p.length >= 8 && p.length <= 128;
export const LOGIN_MAX_FAILS = 5;
export const LOGIN_LOCK_MS = 60_000;
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
export const randomHex = (bytes = 16) => hex(crypto.getRandomValues(new Uint8Array(bytes)));

// shortcut: 100k PBKDF2 iterations and a per-username lockout; raise the cost and add SSO + MFA (report §5.4) before production.
export async function hashPassword(password: string, saltHex: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const salt = Uint8Array.from(saltHex.match(/../g) ?? [], (h) => parseInt(h, 16));
  return hex(new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 100_000 }, key, 256)));
}

// FR4: staff and ground equipment per turnaround (report Tables 4.2 and 4.3)
export type Need = { kind: "staff" | "gse"; type: string; n: number };
export const NEEDS: Need[] = [
  { kind: "staff", type: "Ramp", n: 2 }, { kind: "staff", type: "Gate", n: 2 }, { kind: "staff", type: "Baggage", n: 3 },
  { kind: "staff", type: "Fuel", n: 1 }, { kind: "staff", type: "Servicing", n: 1 }, { kind: "staff", type: "Catering", n: 2 },
  { kind: "staff", type: "Cleaning", n: 3 },
  ...["Belt loader", "Baggage tractor", "GPU", "Passenger stairs", "Pushback tractor", "Fuel truck", "Catering truck", "Water & lavatory"]
    .map((type) => ({ kind: "gse" as const, type, n: 1 })),
];
// Demo pool: four turnarounds' worth of everything.
export const POOL = NEEDS.flatMap((n) =>
  Array.from({ length: n.kind === "gse" ? 4 : n.n * 4 }, (_, i) => ({ kind: n.kind, type: n.type, name: `${n.type} ${i + 1}` })),
);

export type Resource = { id: number; kind: "staff" | "gse"; type: string; name: string };
export type Booking = { flight_id: number; resource_id: number };
export type Win = { start: number; end: number };
export type Conflict = { resource_id: number; flight_id: number; other_flight_id: number }; // flight_id is the later one, which should move
export type Move = { flight_id: number; from: number; to: number };

export const MANAGED_MIN = 90; // flights departing within 90 min (or on stand) get a TOBT and resources

export function flightWindow(f: TobtInput, now: number): Win {
  return { start: f.on_block ?? f.eta, end: projectedEnd(f, now) };
}

export function managedWindows(flights: (TobtInput & { id: number; off_block: number | null })[], now: number) {
  const m = new Map<number, Win>();
  for (const f of flights)
    if (f.off_block == null && (f.on_block != null || f.std - now <= MANAGED_MIN * MIN)) m.set(f.id, flightWindow(f, now));
  return m;
}

const overlap = (a: Win, b: Win) => a.start < b.end && b.start < a.end;

// A resource held by two flights whose windows overlap. Bookings of flights without a window (departed, far future) are ignored.
export function findConflicts(bookings: Booking[], win: Map<number, Win>): Conflict[] {
  const byRes = new Map<number, number[]>();
  for (const b of bookings) if (win.has(b.flight_id)) byRes.set(b.resource_id, [...(byRes.get(b.resource_id) ?? []), b.flight_id]);
  const out: Conflict[] = [];
  for (const [resource_id, ids] of byRes) {
    ids.sort((a, b) => win.get(a)!.start - win.get(b)!.start || a - b);
    let keep = ids[0];
    for (const cur of ids.slice(1)) {
      if (win.get(cur)!.start < win.get(keep)!.end) out.push({ resource_id, flight_id: cur, other_flight_id: keep });
      else keep = cur;
    }
  }
  return out;
}

function freeResource(like: Resource, flight_id: number, resources: Resource[], bookings: Booking[], win: Map<number, Win>, taken: Set<number>) {
  const w = win.get(flight_id)!;
  const busy = new Set(bookings.filter((b) => b.flight_id !== flight_id && win.has(b.flight_id) && overlap(win.get(b.flight_id)!, w)).map((b) => b.resource_id));
  const mine = new Set(bookings.filter((b) => b.flight_id === flight_id).map((b) => b.resource_id));
  return resources.find((r) => r.kind === like.kind && r.type === like.type && !busy.has(r.id) && !mine.has(r.id) && !taken.has(r.id));
}

// One-click fix: move each clashing booking to a free resource of the same type. Moves apply to a working copy so later ones see earlier ones.
export function planReassign(conflicts: Conflict[], resources: Resource[], bookings: Booking[], win: Map<number, Win>) {
  let work = bookings.map((b) => ({ ...b }));
  const moves: Move[] = [];
  const unresolved: Conflict[] = [];
  for (const c of conflicts) {
    const like = resources.find((r) => r.id === c.resource_id)!;
    const to = freeResource(like, c.flight_id, resources, work, win, new Set());
    if (!to) { unresolved.push(c); continue; }
    work = work.map((b) => (b.flight_id === c.flight_id && b.resource_id === c.resource_id ? { ...b, resource_id: to.id } : b));
    moves.push({ flight_id: c.flight_id, from: c.resource_id, to: to.id });
  }
  return { moves, unresolved };
}

// Initial allocation of a flight's needs from free resources; `short` lists what the pool could not cover.
export function allocate(flight_id: number, resources: Resource[], bookings: Booking[], win: Map<number, Win>) {
  const picks: number[] = [];
  const short: string[] = [];
  const mine = [...bookings];
  for (const need of NEEDS)
    for (let i = 0; i < need.n; i++) {
      const r = freeResource({ id: 0, kind: need.kind, type: need.type, name: "" }, flight_id, resources, mine, win, new Set(picks));
      if (r) { picks.push(r.id); mine.push({ flight_id, resource_id: r.id }); } else short.push(need.type);
    }
  return { picks, short };
}

const p2 = (n: number) => String(n).padStart(2, "0");
const hm = (ms: number) => `${p2(new Date(ms).getHours())}${p2(new Date(ms).getMinutes())}`;

export type MsgInput = {
  flight_no: string; route: string; reg: string; off_block: number;
  adult: number; child: number; infant: number; bags: number; bag_kg: number;
  delay: { code: string; minutes: number } | null;
};
export type Msg = { type: "MVT" | "LDM" | "CPM" | "UCM"; body: string };

// shortcut: simplified layouts of the IATA AHM 780 messages, check them against the AHM before connecting to a real OCC.
// A321s are bulk loaded, so CPM and UCM carry no ULD lines.
export function buildMessages(m: MsgInput): Msg[] {
  const [orig, dest = ""] = m.route.split("-");
  const id = `${m.flight_no}/${p2(new Date(m.off_block).getDate())}.${m.reg.replace(/-/g, "")}.${orig}`;
  const pax = m.adult + m.child + m.infant;
  const lines: Record<Msg["type"], string[]> = {
    MVT: ["MVT", id, `AD${hm(m.off_block)} ${dest}`, `PX${pax}`, ...(m.delay ? [`DL${m.delay.code}/${String(m.delay.minutes).padStart(4, "0")}`] : [])],
    LDM: ["LDM", id, `-${dest}.${m.adult}/${m.child}/${m.infant}.T${m.bag_kg}`, `PAX/${pax}`],
    CPM: ["CPM", id, "-NIL", `SI BULK LOADED ${m.bags} BAGS`],
    UCM: ["UCM", id, "OUT", "-NIL", "SI BULK LOADED"],
  };
  return (Object.keys(lines) as Msg["type"][]).map((type) => ({ type, body: lines[type].join("\n") }));
}

// ---- Screens: turnaround stage and the Ramp checklist ----

export const STAGES = ["Arrival", "Servicing", "Load & board", "Pushback"] as const;

// Where the turnaround stands, read from what has been recorded (index into STAGES).
export function stageOf(f: { on_block: number | null; milestones: Record<string, Milestone> }): number {
  const started = (k: string) => f.milestones[k]?.started_at != null;
  if (f.on_block == null) return 0;
  if (started("final_checks") || started("pushback_prep")) return 3;
  if (started("boarding") || started("bag_load")) return 2;
  return f.milestones.deboarding?.finished_at != null ? 1 : 0;
}

export type RampEvent = { key: string; label: string; task?: string; kind: "on_block" | "start" | "finish" | "off_block"; plan: number; at: number | null; late: boolean };

// One tap per event: on-block, each task's start and finish in planned order, then off-block. `next` is the first one not recorded yet.
export function rampEvents(
  f: { eta: number; std: number; on_block: number | null; off_block: number | null; milestones: Record<string, Milestone> }, now: number,
): { events: RampEvent[]; next: RampEvent } {
  const base = f.on_block ?? f.eta;
  const mk = (e: Omit<RampEvent, "late">): RampEvent => ({ ...e, late: e.at == null && now > e.plan && (e.kind === "on_block" || f.on_block != null) });
  const tasks = TASKS.flatMap((t) => [
    mk({ key: `${t.key}:start`, label: `${t.label} started`, task: t.key, kind: "start", plan: base + t.start * MIN, at: f.milestones[t.key]?.started_at ?? null }),
    mk({ key: `${t.key}:finish`, label: `${t.label} finished`, task: t.key, kind: "finish", plan: base + t.end * MIN, at: f.milestones[t.key]?.finished_at ?? null }),
  ]).sort((a, b) => a.plan - b.plan);
  const events = [
    mk({ key: "on_block", label: "On-block", kind: "on_block", plan: f.eta, at: f.on_block }),
    ...tasks,
    mk({ key: "off_block", label: "Off-block", kind: "off_block", plan: f.std, at: f.off_block }),
  ];
  return { events, next: events.find((e) => e.at == null) ?? events[events.length - 1] };
}

// ---- Playground (TURNSYNC_DEMO=1): each guest gets a private flight and walks through the five roles ----

export const GUEST_PREFIX = "guest-";
export const isGuest = (username: string) => username.startsWith(GUEST_PREFIX);
export const tourFlightNo = (userId: number) => `VJ${9000 + userId}`;
export const TOUR_LATE_MIN = 15; // the "inbound is late" step moves the ETA by this much

// Lands in 5 min, 35 min on stand. Whole minutes, so an ETA typed as HH:MM compares cleanly with STA.
export function tourFlight(userId: number, now: number): FlightRow {
  const sta = Math.ceil(now / MIN) * MIN + 5 * MIN;
  return {
    flight_no: tourFlightNo(userId), route: "SGN-HAN", reg: `VN-A${9000 + userId}`, ac_type: "A321", stand: String(20 + (userId % 20)),
    sta, std: sta + 35 * MIN, pax_adult: 180, pax_child: 6, pax_infant: 1, bags: 100,
  };
}

type TourFlight = {
  sta: number; std: number; eta: number; tobt: number | null; on_block: number | null; off_block: number | null;
  milestones: Record<string, Milestone>; loadsheet: { status: string } | null;
};

// The role for each step and how its progress is read from the flight itself, so no tour state is stored.
// A step also counts as done once the flight has left, so skipping ahead never strands the guest.
const STEPS: { role: Role; done: (f: TourFlight) => boolean }[] = [
  // A shift of 10 min or less would not need a confirmation, so step 2 could never happen.
  { role: "OCC", done: (f) => f.eta - f.sta > 10 * MIN || f.on_block != null },
  { role: "Turnaround Control", done: (f) => (f.tobt ?? 0) > f.std || f.on_block != null },
  { role: "Ramp", done: (f) => f.on_block != null },
  { role: "Ramp", done: (f) => f.milestones.deboarding?.finished_at != null },
  { role: "Load Control", done: (f) => f.loadsheet != null },
  { role: "Captain EFB", done: (f) => f.loadsheet?.status === "signed" },
  { role: "Ramp", done: () => false },
];
export const TOUR = STEPS.map((s) => ({ ...s, done: (f: TourFlight) => f.off_block != null || s.done(f) }));

// Index of the first step not done yet; -1 when the whole tour is complete.
export const tourStep = (f: TourFlight) => TOUR.findIndex((s) => !s.done(f));
