import { test } from "node:test";
import assert from "node:assert/strict";
import { briefingIssues, etaChanges, turnaroundProgress } from "./logic.ts";

test("briefing draft validates required data, calendar dates and local time", () => {
  const draft = { coordinator: "Nguyen", date: "2026-12-03", time: "10:30", stand: "12", note: "Monitor boarding" };
  assert.deepEqual(briefingIssues(draft), []);
  assert.equal(briefingIssues({ ...draft, coordinator: " ", date: "2026-02-30", time: "24:00", stand: " ", note: "x".repeat(501) }).length, 5);
  assert.deepEqual(briefingIssues({ ...draft, date: "2028-02-29" }), []);
  assert.equal(briefingIssues({ ...draft, date: "invalid" }).length, 1);
});
import { MIN, TASKS, taskState, parseScheduleCsv, windowAtRisk, predictTobt, tobtAction, simulateTsat, worstOverrun, suggestDelayCode, delayReport, calcLoadsheet, signatureHash, verifySignature, can, validUsername, validPassword, hashPassword, findConflicts, planReassign, allocate, buildMessages, POOL, NEEDS, stageOf, rampEvents, TOUR, tourStep, tourFlight, tourFlightNo, isGuest } from "./logic.ts";

const t = (key: string) => TASKS.find((x) => x.key === key)!;
const ob = 1_000_000_000_000;

test("taskState: pending, running, done, late", () => {
  const refuel = t("refuel"); // planned end T+20
  assert.equal(taskState(refuel, null, ob, undefined), "pending"); // not on-block yet
  assert.equal(taskState(refuel, ob, ob + 6 * MIN, undefined), "pending");
  assert.equal(taskState(refuel, ob, ob + 6 * MIN, { started_at: ob + 5 * MIN, finished_at: null }), "running");
  assert.equal(taskState(refuel, ob, ob + 19 * MIN, { started_at: ob + 5 * MIN, finished_at: ob + 18 * MIN }), "done");
  assert.equal(taskState(refuel, ob, ob + 21 * MIN, { started_at: ob + 5 * MIN, finished_at: null }), "late");
  assert.equal(taskState(refuel, ob, ob + 21 * MIN, { started_at: ob + 5 * MIN, finished_at: ob + 21 * MIN }), "done"); // finished late stays done
});

test("tasks end within the 30-minute standard", () => {
  assert.equal(Math.max(...TASKS.map((x) => x.end)), 30);
});

test("turnaroundProgress follows Ramp start and finish updates without treating overdue work as completed", () => {
  const initial = turnaroundProgress({});
  assert.equal(initial.completed.length, 0);
  assert.equal(initial.running.length, 0);
  assert.equal(initial.pending.length, TASKS.length);
  const milestones = {
    chocks_gpu: { started_at: ob, finished_at: ob + MIN },
    deboarding: { started_at: ob + 2 * MIN, finished_at: null as number | null },
    refuel: { started_at: ob + 5 * MIN, finished_at: null as number | null },
  };
  const started = turnaroundProgress(milestones);
  assert.deepEqual(started.completed.map((task) => task.key), ["chocks_gpu"]);
  assert.deepEqual(started.running.map((task) => task.key), ["deboarding", "refuel"]);
  assert.equal(started.pending.length, TASKS.length - 3);
  const finished = turnaroundProgress({ ...milestones, deboarding: { ...milestones.deboarding, finished_at: ob + 12 * MIN } });
  assert.deepEqual(finished.completed.map((task) => task.key), ["chocks_gpu", "deboarding"]);
  assert.deepEqual(finished.running.map((task) => task.key), ["refuel"]);
  assert.deepEqual(turnaroundProgress({ refuel: { started_at: null, finished_at: 0 } }).completed.map((task) => task.key), ["refuel"]);
});

const day = new Date(2026, 10, 27);
const head = "flight_no,route,reg,stand,sta,std,pax_adult,pax_child,pax_infant,bags";

test("parseScheduleCsv: valid rows (CRLF + BOM)", () => {
  const r = parseScheduleCsv(`﻿${head}\r\nvj123,sgn-han,vn-a1,12,08:00,08:40,150,10,2,90\r\n`, day);
  assert.deepEqual(r.errors, []);
  assert.equal(r.rows[0].flight_no, "VJ123");
  assert.equal(r.rows[0].std - r.rows[0].sta, 40 * MIN);
  assert.equal(r.rows[0].ac_type, "A321");
});

test("parseScheduleCsv: rejects bad input", () => {
  assert.match(parseScheduleCsv("flight_no,route\nVJ1,SGN-HAN", day).errors[0], /Missing column.*reg/);
  assert.match(parseScheduleCsv("", day).errors[0], /empty/);
  const bad = parseScheduleCsv(`${head}\nVJ1,SGN-HAN,A1,12,8am,08:40,1,0,0,1\nVJ2,SGN-DAD,A2,13,09:00,08:30,1,0,0,1\nVJ3,SGN-DAD,A3,13,09:00,09:40,-5,0,0,1`, day);
  assert.equal(bad.rows.length, 0);
  assert.match(bad.errors[0], /Line 2.*sta "8am"/);
  assert.match(bad.errors[1], /Line 3.*std must be after sta/);
  assert.match(bad.errors[2], /Line 4.*pax_adult/);
});

test("parseScheduleCsv: duplicate flight is reported, first kept", () => {
  const row = "VJ1,SGN-HAN,A1,12,08:00,08:40,1,0,0,1";
  const r = parseScheduleCsv(`${head}\n${row}\n${row}`, day);
  assert.equal(r.rows.length, 1);
  assert.match(r.errors[0], /Line 3.*duplicate/);
});

test("windowAtRisk: true when ETA leaves under 30 minutes", () => {
  assert.equal(windowAtRisk(ob, ob + 30 * MIN), false);
  assert.equal(windowAtRisk(ob, ob + 29 * MIN), true);
});

test("etaChanges: reports active flight ETA edits once, not initial or new flights", () => {
  const original = { id: 1, flight_no: "VJ123", eta: ob, off_block: null };
  const updated = { ...original, eta: ob + 10 * MIN };
  assert.deepEqual(etaChanges(null, [original]), []);
  assert.deepEqual(etaChanges([], [original]), []);
  assert.deepEqual(etaChanges([original], [updated]), [
    { flightId: 1, flightNo: "VJ123", previous: ob, current: updated.eta },
  ]);
  assert.deepEqual(etaChanges([updated], [{ ...updated }]), []);
  assert.deepEqual(etaChanges([updated], [original]), [
    { flightId: 1, flightNo: "VJ123", previous: updated.eta, current: ob },
  ]);
  assert.deepEqual(etaChanges([original], [{ ...updated, off_block: ob }]), []);
  assert.deepEqual(etaChanges([original], []), []);
});

// ---- Stage 2 ----
const base = 1_200_000_000_000; // whole minute
const at = (m: number) => base + m * MIN;
const finishedAtPlan = (skip: string[] = []) =>
  Object.fromEntries(TASKS.filter((x) => !skip.includes(x.key)).map((x) => [x.key, { started_at: at(x.start), finished_at: at(x.end) }]));

test("predictTobt: on plan keeps STD", () => {
  const f = { std: at(35), eta: at(0), on_block: at(0), milestones: {} };
  assert.equal(predictTobt(f, at(10)), at(35));
});

test("predictTobt: refuel overrun pushes the tail and TOBT", () => {
  const f = { std: at(30), eta: at(0), on_block: at(0), milestones: { ...finishedAtPlan(["refuel", "final_checks", "pushback_prep"]), refuel: { started_at: at(5), finished_at: null } } };
  // refuel projected to T+28, final checks T+28–31, equipment removal T+31–33
  assert.equal(predictTobt(f, at(26)), at(33));
});

test("predictTobt: late inbound squeezes the window, on-time inbound keeps STD", () => {
  assert.equal(predictTobt({ std: at(40), eta: at(25), on_block: null, milestones: {} }, at(0)), at(55));
  assert.equal(predictTobt({ std: at(40), eta: at(0), on_block: null, milestones: {} }, at(0)), at(40));
});

test("tobtAction: dead band, auto up to 5 min, confirm above", () => {
  assert.equal(tobtAction(null, at(40)), "auto");
  assert.equal(tobtAction(at(40), at(41)), "none");
  assert.equal(tobtAction(at(40), at(42)), "auto");
  assert.equal(tobtAction(at(40), at(45)), "auto");
  assert.equal(tobtAction(at(40), at(46)), "confirm");
  assert.equal(tobtAction(at(40), at(34)), "confirm"); // earlier also needs confirming
});

test("simulateTsat: keeps the slot only when sent 5+ min before the old TOBT", () => {
  assert.deepEqual(simulateTsat(null, at(40), at(0)), { slotLost: false, tsat: at(45) });
  assert.deepEqual(simulateTsat(at(40), at(50), at(34)), { slotLost: false, tsat: at(55) });
  assert.deepEqual(simulateTsat(at(40), at(50), at(36)), { slotLost: true, tsat: at(80) });
  assert.equal(simulateTsat(at(40), at(38), at(39)).slotLost, false); // earlier TOBT never loses the slot
});

test("worstOverrun and suggestDelayCode", () => {
  const f = { sta: at(0), on_block: at(0), milestones: { ...finishedAtPlan(["refuel"]), refuel: { started_at: at(5), finished_at: at(27) } } };
  assert.equal(worstOverrun(f, at(30)), "refuel");
  assert.equal(suggestDelayCode(f, at(30)), "36");
  assert.equal(suggestDelayCode({ ...f, on_block: at(20), milestones: {} }, at(21)), "93"); // aircraft arrived 20 min after STA
  assert.equal(suggestDelayCode({ sta: at(0), on_block: at(0), milestones: finishedAtPlan() }, at(30)), "99");
  assert.equal(worstOverrun({ on_block: null, milestones: {} }, at(30)), null);
});

test("delayReport totals and ordering", () => {
  const r = delayReport([
    { iata_code: "36", minutes: 20, route: "SGN-HAN", task: "refuel" },
    { iata_code: "93", minutes: 30, route: "SGN-HAN", task: null },
    { iata_code: "36", minutes: 10, route: "SGN-DAD", task: "refuel" },
  ]);
  assert.equal(r.flights, 3);
  assert.equal(r.minutes, 60);
  assert.deepEqual(r.byCode, [{ key: "36", flights: 2, minutes: 30 }, { key: "93", flights: 1, minutes: 30 }]);
  assert.deepEqual(r.byRoute[0], { key: "SGN-HAN", flights: 2, minutes: 50 });
  assert.equal(r.byTask[1].key, "none");
});

// ---- Stage 3 ----
const fig = { adult: 150, child: 10, infant: 2, bags: 90, bag_kg: 1350, fuel_kg: 10_000 };

test("calcLoadsheet: nominal load", () => {
  const r = calcLoadsheet(fig);
  assert.equal(r.pax_kg, 150 * 84 + 10 * 35 + 2 * 10);
  assert.equal(r.zfw, 48_500 + 12_970 + 1_350);
  assert.equal(r.tow, r.zfw + 10_000);
  assert.deepEqual(r.issues, []);
});

test("calcLoadsheet: flags MZFW, MTOW, seats and bad input", () => {
  assert.match(calcLoadsheet({ ...fig, bag_kg: 14_000 }).issues.join(), /MZFW/);
  assert.match(calcLoadsheet({ adult: 230, child: 0, infant: 0, bags: 230, bag_kg: 3450, fuel_kg: 25_000 }).issues.join(), /MTOW/);
  assert.match(calcLoadsheet({ ...fig, adult: 200, child: 31 }).issues.join(), /231 seated/);
  assert.equal(calcLoadsheet({ ...fig, adult: -1 }).ok, false);
  assert.equal(calcLoadsheet({ ...fig, bags: NaN }).ok, false);
  assert.equal(calcLoadsheet({ ...fig, fuel_kg: 1.5 }).ok, false);
});

test("signature: verifies, and any change to the document breaks it", async () => {
  const doc = { flight_no: "VJ120", version: 2, figures: JSON.stringify(fig), zfw: 62_820, tow: 72_820, notoc: "No dangerous goods" };
  const sig_hash = await signatureHash(doc, "Capt. Nguyen", at(10));
  const signed = { ...doc, signed_by: "Capt. Nguyen", signed_at: at(10), sig_hash };
  assert.equal(await verifySignature(signed), true);
  assert.equal(await verifySignature({ ...signed, tow: 72_821 }), false);
  assert.equal(await verifySignature({ ...signed, notoc: "DG on board" }), false);
  assert.equal(await verifySignature({ ...signed, signed_by: "Someone else" }), false);
  assert.equal(await verifySignature({ ...signed, sig_hash: null }), false);
});

// ---- Stage 4 ----
test("PERMS: each role can only do its own writes", () => {
  assert.equal(can("Ramp", "milestone"), true);
  assert.equal(can("Ramp", "loadsheet_sign"), false);
  assert.equal(can("Captain EFB", "loadsheet_sign"), true);
  assert.equal(can("Captain EFB", "tobt_confirm"), false);
  assert.equal(can("Load Control", "reset_demo"), false);
  assert.equal(can("OCC", "reset_demo"), true);
});

test("credentials: validation and salted hash", async () => {
  assert.equal(validUsername("an.nguyen-01"), true);
  for (const bad of ["ab", "Upper", "has space", "x".repeat(33), "a@b", ""]) assert.equal(validUsername(bad), false, bad);
  assert.equal(validPassword("12345678"), true);
  assert.equal(validPassword("1234567"), false);
  assert.equal(validPassword("x".repeat(129)), false);
  const salt = "00112233445566778899aabbccddeeff";
  const h = await hashPassword("correct horse", salt);
  assert.equal(h.length, 64);
  assert.equal(h, await hashPassword("correct horse", salt));
  assert.notEqual(h, await hashPassword("correct horsf", salt));
  assert.notEqual(h, await hashPassword("correct horse", "ffeeddccbbaa99887766554433221100"));
});

test("PERMS: admin only manages accounts", () => {
  assert.equal(can("Admin", "user_manage"), true);
  assert.equal(can("Admin", "milestone"), false);
  assert.equal(can("OCC", "user_manage"), false);
});

const res = (id: number, type: string, kind: "staff" | "gse" = "gse") => ({ id, kind, type, name: `${type} ${id}` });
const W = (a: number, b: number) => ({ start: at(a), end: at(b) });

test("findConflicts: overlapping windows on one resource, later flight moves", () => {
  const win = new Map([[1, W(0, 30)], [2, W(20, 50)], [3, W(30, 60)]]);
  const c = findConflicts([{ flight_id: 1, resource_id: 7 }, { flight_id: 2, resource_id: 7 }, { flight_id: 3, resource_id: 7 }], win);
  assert.deepEqual(c, [{ resource_id: 7, flight_id: 2, other_flight_id: 1 }]); // 3 starts when 1 ends: no clash with 1, and 2 moves away
  assert.deepEqual(findConflicts([{ flight_id: 9, resource_id: 7 }, { flight_id: 1, resource_id: 7 }], win), []); // flight 9 has no window
});

test("planReassign: moves to a free resource of the same type, reports when none is free", () => {
  const resources = [res(1, "GPU"), res(2, "GPU"), res(3, "Fuel truck")];
  const win = new Map([[1, W(0, 30)], [2, W(10, 40)]]);
  const bookings = [{ flight_id: 1, resource_id: 1 }, { flight_id: 2, resource_id: 1 }];
  const conflicts = findConflicts(bookings, win);
  assert.deepEqual(planReassign(conflicts, resources, bookings, win).moves, [{ flight_id: 2, from: 1, to: 2 }]);
  const noSpare = planReassign(conflicts, [res(1, "GPU")], bookings, win);
  assert.equal(noSpare.moves.length, 0);
  assert.equal(noSpare.unresolved.length, 1);
});

test("allocate: covers every need from the pool, avoids busy resources, reports shortage", () => {
  const pool = POOL.map((p, i) => ({ id: i + 1, ...p }));
  const win = new Map([[1, W(0, 30)], [2, W(10, 40)]]);
  const a = allocate(1, pool, [], win);
  assert.deepEqual(a.short, []);
  assert.equal(a.picks.length, NEEDS.reduce((s, n) => s + n.n, 0));
  const b = allocate(2, pool, a.picks.map((id) => ({ flight_id: 1, resource_id: id })), win);
  assert.equal(b.picks.filter((id) => a.picks.includes(id)).length, 0);
  assert.deepEqual(allocate(1, pool.filter((r) => r.type !== "GPU"), [], win).short, ["GPU"]);
});

test("buildMessages: MVT, LDM, CPM, UCM layouts", () => {
  const off = new Date(2026, 10, 27, 10, 15).getTime();
  const m = Object.fromEntries(buildMessages({ flight_no: "VJ120", route: "SGN-HAN", reg: "VN-A601", off_block: off, adult: 150, child: 10, infant: 2, bags: 90, bag_kg: 1350, delay: { code: "36", minutes: 20 } }).map((x) => [x.type, x.body]));
  assert.equal(m.MVT, "MVT\nVJ120/27.VNA601.SGN\nAD1015 HAN\nPX162\nDL36/0020");
  assert.equal(m.LDM, "LDM\nVJ120/27.VNA601.SGN\n-HAN.150/10/2.T1350\nPAX/162");
  assert.equal(m.CPM, "CPM\nVJ120/27.VNA601.SGN\n-NIL\nSI BULK LOADED 90 BAGS");
  assert.equal(m.UCM, "UCM\nVJ120/27.VNA601.SGN\nOUT\n-NIL\nSI BULK LOADED");
  const noDelay = buildMessages({ flight_no: "VJ1", route: "SGN-DAD", reg: "VN-A1", off_block: off, adult: 1, child: 0, infant: 0, bags: 1, bag_kg: 15, delay: null });
  assert.doesNotMatch(noDelay[0].body, /DL/);
});

test("stageOf follows what was recorded", () => {
  const f = (m: Record<string, { started_at: number | null; finished_at: number | null }>, on_block: number | null = 1) => ({ on_block, milestones: m });
  assert.equal(stageOf(f({}, null)), 0);
  assert.equal(stageOf(f({ deboarding: { started_at: 1, finished_at: null } })), 0);
  assert.equal(stageOf(f({ deboarding: { started_at: 1, finished_at: 2 } })), 1);
  assert.equal(stageOf(f({ boarding: { started_at: 3, finished_at: null } })), 2);
  assert.equal(stageOf(f({ final_checks: { started_at: 4, finished_at: null } })), 3);
});

test("rampEvents lists on-block, each task start/finish in plan order, then off-block; next is the first open one", () => {
  const base = { eta: 0, std: 35 * MIN, off_block: null };
  const before = rampEvents({ ...base, on_block: null, milestones: {} }, 0);
  assert.equal(before.events.length, 2 + TASKS.length * 2);
  assert.equal(before.next.kind, "on_block");
  assert.ok(before.events.slice(1, -1).every((e, i, a) => i === 0 || a[i - 1].plan <= e.plan));
  const r = rampEvents({ ...base, on_block: 0, milestones: { chocks_gpu: { started_at: MIN, finished_at: null } } }, 4 * MIN);
  assert.equal(r.events[0].at, 0);
  assert.equal(r.next.key, "deboarding:start"); // chocks started at T+1, deboarding starts at T+2
  assert.ok(r.events.find((e) => e.key === "chocks_gpu:finish")!.late); // planned T+3, now T+4
  assert.ok(!r.events.find((e) => e.key === "chocks_gpu:start")!.late);
});

test("tour: each step is read from the guest's own flight, in order, and a departed flight completes it", () => {
  const now = 1_000_000_000_000;
  const row = tourFlight(7, now);
  assert.equal(row.flight_no, tourFlightNo(7));
  assert.equal(row.sta % MIN, 0);
  assert.ok(isGuest("guest-ab12cd34") && !isGuest("ramp1"));
  const f = { ...row, eta: row.sta, tobt: row.std as number | null, on_block: null as number | null, off_block: null as number | null, milestones: {} as Record<string, { started_at: number | null; finished_at: number | null }>, loadsheet: null as { status: string } | null };
  assert.equal(tourStep(f), 0);
  f.eta = row.sta + 5 * MIN; // too small a shift would never ask for a TOBT confirmation
  assert.equal(tourStep(f), 0);
  f.eta = row.sta + 15 * MIN;
  assert.equal(tourStep(f), 1);
  f.tobt = row.std + 10 * MIN;
  assert.equal(tourStep(f), 2);
  f.on_block = now;
  assert.equal(tourStep(f), 3);
  f.milestones = { deboarding: { started_at: now, finished_at: now } };
  assert.equal(tourStep(f), 4);
  f.loadsheet = { status: "sent" };
  assert.equal(tourStep(f), 5);
  f.loadsheet = { status: "signed" };
  assert.equal(tourStep(f), 6);
  f.off_block = now;
  assert.equal(tourStep(f), -1);
  assert.equal(tourStep({ ...f, eta: row.sta, tobt: row.std, on_block: null, milestones: {}, loadsheet: null }), -1); // left without doing the earlier steps
  assert.equal(TOUR.length, 7);
});

test("Fluent Gantt data preserves planned and overdue task intervals", async () => {
  const { buildGanttData } = await import("./views/ganttData.ts");
  const refuel = t("refuel");
  const label = `${refuel.label} · ${refuel.team}`;
  const start = ob + refuel.start * MIN;
  const end = ob + refuel.end * MIN;
  const f = { eta: ob, on_block: ob, milestones: { refuel: { started_at: start, finished_at: end + 2 * MIN } } };
  const points = buildGanttData(f, end + 3 * MIN).filter(p => String(p.y).startsWith(label));
  assert.deepEqual(points.map(p => [p.legend, +(p.x.start as Date), +(p.x.end as Date)]), [
    ["Plan", start, end], ["Actual", start, end], ["Over plan", end, end + 2 * MIN],
  ]);
  assert.match(String(points[0].y), /Done/);

  const running = buildGanttData({ ...f, milestones: { refuel: { started_at: end + MIN, finished_at: null } } }, end + 3 * MIN)
    .filter(p => String(p.y).startsWith(label));
  assert.deepEqual(running.map(p => p.legend), ["Plan", "Over plan"]);
  assert.equal(+(running[1].x.start as Date), end + MIN);
  assert.equal(+(running[1].x.end as Date), end + 3 * MIN);
  assert.match(String(running[0].y), /Late/);
});

test("Fluent Gantt uses ETA before arrival and retains early actual starts", async () => {
  const { buildGanttData } = await import("./views/ganttData.ts");
  const refuel = t("refuel");
  const label = `${refuel.label} · ${refuel.team}`;
  const eta = ob + 10 * MIN;
  const inbound = buildGanttData({ eta, on_block: null, milestones: {} }, ob)
    .filter(p => String(p.y).startsWith(label));
  assert.equal(inbound.length, 1);
  assert.equal(+(inbound[0].x.start as Date), eta + refuel.start * MIN);
  assert.equal(+(inbound[0].x.end as Date), eta + refuel.end * MIN);
  assert.match(String(inbound[0].y), /Planned/);

  const earlyStart = ob + (refuel.start - 1) * MIN;
  const earlyEnd = ob + (refuel.end - 1) * MIN;
  const arrived = buildGanttData({ eta, on_block: ob, milestones: { refuel: { started_at: earlyStart, finished_at: earlyEnd } } }, earlyEnd)
    .filter(p => String(p.y).startsWith(label));
  assert.deepEqual(arrived.map(p => [p.legend, +(p.x.start as Date), +(p.x.end as Date)]), [
    ["Plan", ob + refuel.start * MIN, ob + refuel.end * MIN], ["Actual", earlyStart, earlyEnd],
  ]);
});
