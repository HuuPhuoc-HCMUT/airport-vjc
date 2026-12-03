import { execute, select } from "./sql";
import { requireRole, type SessionUser } from "./session";
import {
  GUEST_PREFIX, LOGIN_LOCK_MS, LOGIN_MAX_FAILS, MASS, POOL, ROLES, TASKS, buildMessages, hashPassword, randomHex, signatureHash, validPassword, validUsername, verifySignature,
  type DelayRow, type FlightRow, type Milestone, type Move, type Resource, type Booking, type Role,
} from "../src/logic";

export type Loadsheet = {
  id: number; flight_id: number; version: number; figures: string; zfw: number; tow: number; notoc: string;
  status: "sent" | "signed" | "void"; sent_at: number; signed_by: string | null; signed_at: number | null; sig_hash: string | null;
};
export type Flight = FlightRow & {
  id: number; eta: number; on_block: number | null; off_block: number | null;
  tobt: number | null; tobt_sent_at: number | null; tsat: number | null;
  milestones: Record<string, Milestone>;
  loadsheet: Loadsheet | null; // latest version
};

const label = (key: string) => TASKS.find((t) => t.key === key)?.label ?? key;
const clock = (ms: number) => new Date(ms).toTimeString().slice(0, 5);

// Every write ends in audit(), so this count says whether anything changed since a cached poll was built.
let writes = 0;
export const writeCount = () => writes;

async function audit(actor: string, action: string, flightId: number | null, detail: string, at = Date.now()) {
  writes++;
  await execute('INSERT INTO audit_log ("at", actor, action, flight_id, detail) VALUES ($1,$2,$3,$4,$5)', [at, actor, action, flightId, detail.slice(0, 500)]);
}

export type AuditEntry = { id: number; at: number; actor: string; action: string; detail: string };
export const listAudit = (limit = 200) => {
  requireRole("user_manage"); // the audit trail is admin-only
  return select<AuditEntry>(`SELECT id, "at", actor, action, detail FROM audit_log ORDER BY id DESC LIMIT ${Math.floor(limit)}`);
};

// What happened to one flight, newest first (Turnaround Control timeline).
export const flightTimeline = (flightId: number) =>
  select<AuditEntry>(`SELECT id, "at", actor, action, detail FROM audit_log WHERE flight_id=$1 ORDER BY id DESC LIMIT 12`, [flightId]);

// ---- flights and milestones (FR1, FR2) ----

export async function listFlights(): Promise<Flight[]> {
  // The ERD owns the aircraft, departure and turnaround fields. Legacy flights still
  // hold application-only totals and keys while writes are bridged during migration.
  const flights = await select<Omit<Flight, "milestones" | "loadsheet">>(`
    SELECT f.*, leg.flight_no AS flight_no,
      leg.origin_airport || '-' || leg.destination_airport AS route,
      a.registration_no AS reg, a.aircraft_type AS ac_type, t.stand_no AS stand,
      (extract(epoch FROM t.planned_start_time) * 1000)::bigint AS sta,
      (extract(epoch FROM t.planned_end_time) * 1000)::bigint AS std,
      (extract(epoch FROM t.estimated_arrival_time) * 1000)::bigint AS eta,
      (extract(epoch FROM t.actual_on_block_time) * 1000)::bigint AS on_block,
      (extract(epoch FROM t.actual_off_block_time) * 1000)::bigint AS off_block,
      (extract(epoch FROM t.current_tobt) * 1000)::bigint AS tobt,
      (extract(epoch FROM t.tobt_sent_at) * 1000)::bigint AS tobt_sent_at,
      (extract(epoch FROM t.current_tsat) * 1000)::bigint AS tsat
    FROM flights f JOIN turnaround t ON t.legacy_flight_id=f.id
    JOIN flight leg ON leg.flight_id=t.departure_flight_id
    JOIN aircraft a ON a.aircraft_id=t.aircraft_id ORDER BY t.planned_end_time`);
  const ms = await select<Milestone & { flight_id: number; task: string }>(`
    SELECT t.legacy_flight_id AS flight_id, g.task_type AS task,
      (extract(epoch FROM g.actual_start_time) * 1000)::bigint AS started_at,
      (extract(epoch FROM g.actual_end_time) * 1000)::bigint AS finished_at
    FROM ground_task g JOIN turnaround t ON t.turnaround_id=g.turnaround_id
    WHERE g.actual_start_time IS NOT NULL OR g.actual_end_time IS NOT NULL`);
  const ls = await select<Loadsheet>(
    "SELECT * FROM loadsheets l WHERE version = (SELECT MAX(version) FROM loadsheets WHERE flight_id = l.flight_id)",
  );
  return flights.map((f) => ({
    ...f,
    loadsheet: ls.find((l) => l.flight_id === f.id) ?? null,
    milestones: Object.fromEntries(ms.filter((m) => m.flight_id === f.id).map((m) => [m.task, m])),
  }));
}

// FR1: returns how many rows were new (existing flight_no + std pairs are skipped)
export async function importFlights(rows: FlightRow[]): Promise<number> {
  const actor = requireRole("schedule_import");
  let added = 0;
  for (const r of rows) {
    const res = await execute(
      `INSERT INTO flights (flight_no, route, reg, ac_type, stand, sta, std, eta, pax_adult, pax_child, pax_infant, bags)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$6,$8,$9,$10,$11) ON CONFLICT (flight_no, std) DO NOTHING`,
      [r.flight_no, r.route, r.reg, r.ac_type, r.stand, r.sta, r.std, r.pax_adult, r.pax_child, r.pax_infant, r.bags],
    );
    added += res.rowsAffected;
  }
  await audit(actor, "schedule_import", null, `${added} of ${rows.length} flight(s) imported`);
  return added;
}

export async function updateFlight(f: Flight, eta: number, stand: string) {
  const actor = requireRole("flight_edit");
  await execute("UPDATE turnaround SET estimated_arrival_time=to_timestamp($1::double precision / 1000), stand_no=$2 WHERE legacy_flight_id=$3", [eta, stand, f.id]);
  await audit(actor, "flight_edit", f.id, `${f.flight_no} ETA ${clock(f.eta)}→${clock(eta)}, stand ${f.stand}→${stand}`);
}

export async function setOnBlock(f: Flight, at: number) {
  const actor = requireRole("milestone");
  await execute("UPDATE turnaround SET actual_on_block_time=to_timestamp($1::double precision / 1000) WHERE legacy_flight_id=$2", [at, f.id]);
  await audit(actor, "on_block", f.id, `${f.flight_no} on-block ${clock(at)}`, at);
}

export async function startTask(f: Flight, task: string, at: number) {
  const actor = requireRole("milestone");
  await execute(
    `UPDATE ground_task g SET actual_start_time=COALESCE(g.actual_start_time,to_timestamp($3::double precision / 1000))
     FROM turnaround t WHERE t.turnaround_id=g.turnaround_id AND t.legacy_flight_id=$1 AND g.task_type=$2`,
    [f.id, task, at],
  );
  await audit(actor, "task_start", f.id, `${f.flight_no} ${label(task)} started ${clock(at)}`, at);
}

export async function finishTask(f: Flight, task: string, at: number) {
  const actor = requireRole("milestone");
  await execute(
    `UPDATE ground_task g SET actual_start_time=COALESCE(g.actual_start_time,to_timestamp($3::double precision / 1000)),
       actual_end_time=to_timestamp($3::double precision / 1000)
     FROM turnaround t WHERE t.turnaround_id=g.turnaround_id AND t.legacy_flight_id=$1 AND g.task_type=$2`,
    [f.id, task, at],
  );
  await audit(actor, "task_finish", f.id, `${f.flight_no} ${label(task)} finished ${clock(at)}`, at);
}

export async function clearFlights() {
  const actor = requireRole("reset_demo");
  await execute("DELETE FROM flights"); // children go with it (ON DELETE CASCADE); audit rows keep their text
  await audit(actor, "reset_demo", null, "all flights deleted");
}

// ---- A-CDM / TOBT (FR7) ----

export type AcdmEntry = {
  id: number; flight_no: string; old_tobt: number | null; tobt: number; tsat: number;
  slot_lost: boolean; source: string; at: number;
};

// One row per TOBT sent to the (simulated) A-CDM portal. Log first, so a crash leaves a visible duplicate rather than a gap.
export async function sendTobt(f: Flight, tobt: number, tsat: number, slotLost: boolean, source: "auto" | "confirmed", at: number) {
  const actor = source === "auto" ? "system" : requireRole("tobt_confirm");
  await execute(
    'INSERT INTO acdm_log (flight_id, old_tobt, tobt, tsat, slot_lost, source, "at") VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [f.id, f.tobt, tobt, tsat, slotLost, source, at],
  );
  await execute(`UPDATE turnaround SET current_tobt=to_timestamp($1::double precision / 1000),
    tobt_sent_at=to_timestamp($2::double precision / 1000), current_tsat=to_timestamp($3::double precision / 1000)
    WHERE legacy_flight_id=$4`, [tobt, at, tsat, f.id]);
  await audit(actor, "tobt_sent", f.id, `${f.flight_no} TOBT ${f.tobt ? clock(f.tobt) + "→" : ""}${clock(tobt)} (${source})${slotLost ? ", TSAT slot lost" : ""}`, at);
}

export const listAcdmLog = () =>
  select<AcdmEntry>(`SELECT l.id, leg.flight_no, l.old_tobt,
    (extract(epoch FROM u.proposed_tobt) * 1000)::bigint AS tobt, l.tsat, l.slot_lost, l.source,
    (extract(epoch FROM u.sent_at) * 1000)::bigint AS at
    FROM tobt_update u JOIN acdm_log l ON l.id=u.legacy_acdm_log_id
    JOIN turnaround t ON t.turnaround_id=u.turnaround_id JOIN flight leg ON leg.flight_id=t.departure_flight_id
    ORDER BY l.id DESC LIMIT 100`);

// ---- departure, delay codes (FR9) and IATA messages (FR8) ----

export type Delay = { code: string; minutes: number; task: string | null; note: string };

// Order matters: delay and messages are idempotent, so they go first; off-block removes the flight from every active
// list, so a crash before it can only be retried, never lost.
export async function recordDeparture(f: Flight, at: number, delay?: Delay) {
  const actor = requireRole("departure");
  if (delay)
    await execute(
      `INSERT INTO delays (flight_id, iata_code, minutes, task, note) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (flight_id) DO UPDATE SET iata_code=EXCLUDED.iata_code, minutes=EXCLUDED.minutes, task=EXCLUDED.task, note=EXCLUDED.note`,
      [f.id, delay.code, delay.minutes, delay.task, delay.note],
    );
  const fig = f.loadsheet
    ? JSON.parse(f.loadsheet.figures)
    : { adult: f.pax_adult, child: f.pax_child, infant: f.pax_infant, bags: f.bags, bag_kg: f.bags * MASS.bag };
  for (const m of buildMessages({ flight_no: f.flight_no, route: f.route, reg: f.reg, off_block: at, ...fig, delay: delay ?? null }))
    await execute(
      "INSERT INTO messages (flight_id, type, body, created_at) VALUES ($1,$2,$3,$4) ON CONFLICT (flight_id, type) DO NOTHING",
      [f.id, m.type, m.body, at],
    );
  await execute("UPDATE turnaround SET actual_off_block_time=to_timestamp($1::double precision / 1000) WHERE legacy_flight_id=$2", [at, f.id]);
  await audit(actor, "off_block", f.id, `${f.flight_no} off-block ${clock(at)}${delay ? `, delay ${delay.code}/${delay.minutes} min` : ""}`, at);
}

export const listDelays = () =>
  select<DelayRow & { flight_no: string; note: string }>(
    "SELECT d.iata_code, d.minutes, d.task, d.note, f.route, f.flight_no FROM delays d JOIN flights f ON f.id = d.flight_id",
  );

export type MessageRow = { id: number; type: string; body: string; created_at: number; flight_no: string };
export const listMessages = () =>
  select<MessageRow>("SELECT m.id, m.type, m.body, m.created_at, f.flight_no FROM messages m JOIN flights f ON f.id = m.flight_id ORDER BY m.id DESC LIMIT 40");

// ---- eLoadsheet (FR5) and captain signature (FR6) ----

// Recomputed on the server so a browser without Web Crypto (plain http on a LAN) can still show the result.
export const loadsheetValid = async (f: Flight) => f.loadsheet?.status === "signed" ? verifySignature({ flight_no: f.flight_no, ...f.loadsheet }) : null;

export const listLoadsheets = (flightId: number) =>
  select<Loadsheet>("SELECT * FROM loadsheets WHERE flight_id=$1 ORDER BY version DESC", [flightId]);

// A new version voids every earlier one, including a captain's signature. Void first: a crash then leaves
// no live loadsheet (Load Control resends) rather than two.
export async function sendLoadsheet(f: Flight, figures: string, zfw: number, tow: number, notoc: string, at = Date.now()) {
  const actor = requireRole("loadsheet_send");
  const voided = await execute("UPDATE loadsheets SET status='void' WHERE flight_id=$1 AND status IN ('sent','signed')", [f.id]);
  const [row] = await select<{ version: number }>(
    `INSERT INTO loadsheets (flight_id, version, figures, zfw, tow, notoc, status, sent_at)
     SELECT $1::int, COALESCE(MAX(version), 0) + 1, $2::text, $3::int, $4::int, $5::text, 'sent', $6::bigint FROM loadsheets WHERE flight_id=$1::int
     RETURNING version`,
    [f.id, figures, zfw, tow, notoc, at],
  );
  if (voided.rowsAffected) await audit(actor, "loadsheet_voided", f.id, `${f.flight_no}: earlier version(s) voided by v${row.version}`, at);
  await audit(actor, "loadsheet_sent", f.id, `${f.flight_no} v${row.version} ZFW ${zfw} TOW ${tow}`, at);
}

// Signs only if this exact version is still the live 'sent' one; otherwise the captain would sign a superseded document.
export async function signLoadsheet(f: Flight, ls: Loadsheet, at = Date.now()) {
  const by = requireRole("loadsheet_sign"); // the signer is the logged-in captain account
  const hash = await signatureHash({ flight_no: f.flight_no, ...ls }, by, at);
  const res = await execute(
    "UPDATE loadsheets SET status='signed', signed_by=$1, signed_at=$2, sig_hash=$3 WHERE id=$4 AND status='sent'",
    [by, at, hash, ls.id],
  );
  if (!res.rowsAffected) throw new Error("This loadsheet was replaced by a newer version. Review the new one.");
  await audit(by, "loadsheet_signed", f.id, `${f.flight_no} v${ls.version} sha256 ${hash.slice(0, 16)}…`, at);
}

// ---- resources (FR4) ----

export const listResources = () => select<Resource>("SELECT id, kind, type, name FROM resources ORDER BY id");
export const listAssignments = () => select<Booking>("SELECT flight_id, resource_id FROM assignments");

export async function ensurePool() {
  if ((await listResources()).length) return;
  for (const r of POOL)
    await execute("INSERT INTO resources (kind, type, name) VALUES ($1,$2,$3) ON CONFLICT (name) DO NOTHING", [r.kind, r.type, r.name]);
}

// System allocation of a new turnaround; the PK makes a repeat harmless.
export async function assign(flightId: number, resourceIds: number[]) {
  for (const id of resourceIds)
    await execute("INSERT INTO assignments (flight_id, resource_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [flightId, id]);
}

export async function reassignAll(moves: Move[], label: string) {
  const actor = requireRole("reassign");
  for (const m of moves)
    await execute("UPDATE assignments SET resource_id=$3 WHERE flight_id=$1 AND resource_id=$2", [m.flight_id, m.from, m.to]);
  await audit(actor, "reassign", null, `${label}: ${moves.length} resource(s) re-assigned`);
}

// ---- accounts and login ----

export type UserRow = { id: number; username: string; kind: "admin" | "staff"; role: Role | null; active: boolean; created_at: number; created_by: string | null; last_login: number | null };

export const countUsers = async () => (await select<{ n: number }>("SELECT COUNT(*) AS n FROM users"))[0].n;
export const userActive = async (id: number) => (await select<{ active: boolean }>("SELECT active FROM users WHERE id=$1", [id]))[0]?.active === true;

export async function listUsers() {
  requireRole("user_manage");
  return select<UserRow>("SELECT id, username, kind, role, active, created_at, created_by, last_login FROM users ORDER BY id");
}

function checkNewAccount(username: string, password: string) {
  if (!validUsername(username)) throw new Error("Username: 3 to 32 characters, lowercase letters, digits, . _ -");
  if (!validPassword(password)) throw new Error("Password must be 8 to 128 characters.");
}

// First run only: the INSERT itself refuses when any account exists, so two windows cannot both become the first admin.
export async function createFirstAdmin(username: string, password: string) {
  checkNewAccount(username, password);
  const salt = randomHex();
  const res = await execute(
    "INSERT INTO users (username, kind, role, salt, hash, created_at) SELECT $1::text,'admin',NULL,$2::text,$3::text,$4::bigint WHERE NOT EXISTS (SELECT 1 FROM users)",
    [username, salt, await hashPassword(password, salt), Date.now()],
  );
  if (!res.rowsAffected) throw new Error("An account already exists. Sign in instead.");
  await audit(username, "user_created", null, `first admin ${username} created`);
}

export async function createUser(username: string, password: string, kind: "admin" | "staff", role: Role | null) {
  const actor = requireRole("user_manage");
  checkNewAccount(username, password);
  if (kind === "staff" && !ROLES.includes(role as Role)) throw new Error("Choose a role for the staff account.");
  const salt = randomHex();
  try {
    await execute(
      "INSERT INTO users (username, kind, role, salt, hash, created_at, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)",
      [username, kind, kind === "admin" ? null : role, salt, await hashPassword(password, salt), Date.now(), actor],
    );
  } catch (e) {
    if (/duplicate key|unique/i.test(String(e))) throw new Error(`Username "${username}" is already taken.`);
    throw e;
  }
  await audit(actor, "user_created", null, `${username} (${kind === "admin" ? "admin" : role}) created`);
}

// The last active admin can never be disabled (checked inside the UPDATE), and nobody can disable themselves.
export async function setUserActive(u: UserRow, active: boolean) {
  const actor = requireRole("user_manage");
  if (u.username === actor) throw new Error("You cannot disable your own account.");
  const res = await execute(
    `UPDATE users SET active=$2 WHERE id=$1 AND ($2 OR NOT (kind='admin' AND (SELECT COUNT(*) FROM users WHERE kind='admin' AND active) <= 1))`,
    [u.id, active],
  );
  if (!res.rowsAffected) throw new Error("The last active admin cannot be disabled.");
  await audit(actor, active ? "user_enabled" : "user_disabled", null, `${u.username} ${active ? "enabled" : "disabled"}`);
}

export type LoginResult = { ok: true; user: SessionUser } | { ok: false; message: string };
const BAD = { ok: false, message: "Invalid username or password." } as const;

// Unknown user, wrong password and wrong login type all give the same message until the password is proven right,
// so the form cannot be used to discover usernames. After LOGIN_MAX_FAILS wrong passwords the account locks for LOGIN_LOCK_MS.
export async function login(kind: "admin" | "staff", username: string, password: string, now = Date.now()): Promise<LoginResult> {
  username = username.trim().toLowerCase();
  const [u] = await select<{ id: number; kind: "admin" | "staff"; role: Role | null; active: boolean; salt: string; hash: string; fails: number; locked_until: number }>(
    "SELECT id, kind, role, active, salt, hash, fails, locked_until FROM users WHERE username=$1", [username]);
  if (!u) {
    await hashPassword(password, "00".repeat(16)); // same work as a real check, so timing does not reveal the username
    await audit("anonymous", "login_failed", null, `unknown user ${username.slice(0, 32)}`, now);
    return BAD;
  }
  if (u.locked_until > now) return { ok: false, message: `Too many wrong passwords. Try again in ${Math.ceil((u.locked_until - now) / 1000)} s.` };
  if ((await hashPassword(password, u.salt)) !== u.hash) {
    const lock = u.fails + 1 >= LOGIN_MAX_FAILS;
    await execute("UPDATE users SET fails=$2, locked_until=$3 WHERE id=$1", [u.id, lock ? 0 : u.fails + 1, lock ? now + LOGIN_LOCK_MS : 0]);
    await audit(username, "login_failed", null, `wrong password${lock ? ", account locked" : ""}`, now);
    return BAD;
  }
  if (u.kind !== kind) return { ok: false, message: `This is ${u.kind === "admin" ? "an admin" : "a staff"} account. Use the other sign-in button.` };
  if (!u.active) { await audit(username, "login_failed", null, "account disabled", now); return { ok: false, message: "This account is disabled. Ask an admin." }; }
  await execute("UPDATE users SET fails=0, last_login=$2 WHERE id=$1", [u.id, now]);
  await audit(username, "login", null, `${username} signed in`, now);
  return { ok: true, user: { id: u.id, username, kind: u.kind, role: u.role } };
}

export async function systemStats() {
  requireRole("user_manage");
  const [r] = await select<Record<string, number | string>>(
    `SELECT (SELECT COUNT(*) FROM flights WHERE off_block IS NULL) AS flights_active, (SELECT COUNT(*) FROM flights WHERE off_block IS NOT NULL) AS flights_departed,
            (SELECT COUNT(*) FROM users WHERE active) AS users_active, (SELECT COUNT(*) FROM users WHERE NOT active) AS users_disabled,
            (SELECT COUNT(*) FROM loadsheets WHERE status='signed') AS loadsheets_signed, (SELECT COUNT(*) FROM messages) AS messages,
            (SELECT COUNT(*) FROM delays) AS delays, (SELECT COUNT(*) FROM audit_log) AS audit_rows,
            (SELECT COUNT(*) FROM audit_log WHERE action='login_failed') AS failed_logins,
            (SELECT COUNT(*) FROM aircraft) AS aircraft_records, (SELECT COUNT(*) FROM flight) AS flight_legs,
            (SELECT COUNT(*) FROM turnaround) AS turnarounds, (SELECT COUNT(*) FROM ground_task) AS ground_tasks,
            (SELECT COUNT(*) FROM task_event) AS task_events, (SELECT COUNT(*) FROM tobt_update) AS tobt_updates,
            (SELECT COUNT(*) FROM passenger) AS passengers, (SELECT COUNT(*) FROM baggage) AS baggage_records,
            (SELECT COUNT(*) FROM crew_member) AS crew_members, (SELECT COUNT(*) FROM meal) AS meals,
            current_setting('server_version') AS sql_version`);
  return r;
}

// ---- Playground guests (TURNSYNC_DEMO). Called inside asSystem. ----

// No password can match a random hash, so a guest account can only be entered through startTour.
export async function createGuest(): Promise<SessionUser> {
  const username = GUEST_PREFIX + randomHex(4);
  const [u] = await select<{ id: number }>(
    "INSERT INTO users (username, kind, role, salt, hash, created_at, created_by) VALUES ($1,'staff','OCC',$2,$3,$4,'playground') RETURNING id",
    [username, randomHex(), randomHex(32), Date.now()]);
  await audit(username, "guest_created", null, `${username} started the playground tour`);
  return { id: u.id, username, kind: "staff", role: "OCC" };
}

export const countGuests = async () => (await select<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE username LIKE $1", [GUEST_PREFIX + "%"]))[0].n;

export async function setGuestRole(u: SessionUser, role: Role) {
  await execute("UPDATE users SET role=$2 WHERE id=$1", [u.id, role]);
  await audit(u.username, "guest_role", null, `${u.username} switched to ${role}`);
}

// Their sessions go with them (ON DELETE CASCADE), so guests land back on the sign-in page.
export async function deleteGuests() {
  await execute("DELETE FROM users WHERE username LIKE $1", [GUEST_PREFIX + "%"]);
  await audit("system", "guests_deleted", null, "all playground guests deleted");
}
