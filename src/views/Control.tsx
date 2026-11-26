import { useEffect, useState } from "react";
import { MIN, TASKS, STANDARD_MIN, taskState, windowAtRisk, predictTobt, tobtAction, managedWindows, findConflicts, planReassign, type Booking, type Resource } from "../logic";
import { publishTobt } from "../engine";
import { listAssignments, listResources, reassignAll, type Flight } from "../db";
import { Kpi } from "./widgets";
import { hhmm, type ViewProps } from "./util";

// Predicted vs sent TOBT; a change over 5 min waits for the controller's Confirm (FR7).
function Tobt({ f, now, refresh }: { f: Flight; now: number; refresh: () => Promise<void> }) {
  const p = predictTobt(f, now);
  const needs = f.tobt != null && tobtAction(f.tobt, p) === "confirm";
  return (
    <div className="tobt">
      <span>TOBT {f.tobt ? hhmm(f.tobt) : "—"} · TSAT {f.tsat ? hhmm(f.tsat) : "—"}</span>
      {needs && (
        <button className="alert" onClick={() => publishTobt(f, predictTobt(f, Date.now()), "confirmed").then(refresh)}>
          Confirm TOBT {hhmm(p)} ({p > f.tobt! ? "+" : ""}{Math.round((p - f.tobt!) / MIN)} min)
        </button>
      )}
    </div>
  );
}

// FR4: a resource booked by two overlapping turnarounds (after a late ETA or an overrun); one click moves the later flight to a free one.
function Conflicts({ flights, now, refresh }: ViewProps) {
  const [res, setRes] = useState<Resource[]>([]);
  const [book, setBook] = useState<Booking[]>([]);
  const [err, setErr] = useState("");
  useEffect(() => { Promise.all([listResources(), listAssignments()]).then(([r, b]) => { setRes(r); setBook(b); }).catch(() => {}); }, [flights]);
  const win = managedWindows(flights, now);
  const conflicts = findConflicts(book, win);
  if (!conflicts.length) return null;
  const plan = planReassign(conflicts, res, book, win);
  const no = (id: number) => flights.find((f) => f.id === id)?.flight_no ?? id;
  const groups = new Map<string, number>();
  for (const c of conflicts) { const k = `${no(c.flight_id)} clashes with ${no(c.other_flight_id)}`; groups.set(k, (groups.get(k) ?? 0) + 1); }
  const apply = () => reassignAll(plan.moves, [...new Set(plan.moves.map((m) => no(m.flight_id)))].join(", ")).then(refresh).catch((e) => setErr(String(e.message ?? e)));
  return (
    <section className="conflicts">
      <div>
        <h3>Resource conflicts</h3>
        {[...groups].map(([k, n]) => <p key={k} className="alert">{k} on {n} resource(s)</p>)}
        {plan.unresolved.length > 0 && <p className="alert">{plan.unresolved.length} clash(es) have no free resource of the same type.</p>}
        {err && <p className="alert">{err}</p>}
      </div>
      <button className="primary" disabled={!plan.moves.length} onClick={apply}>Re-assign {plan.moves.length} resource(s)</button>
    </section>
  );
}

export default function Control({ flights, now, refresh }: ViewProps) {
  const onStand = flights.filter((f) => f.on_block != null && f.off_block == null);
  const inbound = flights.filter((f) => f.on_block == null && f.off_block == null);
  const lateTasks = onStand.reduce((n, f) => n + TASKS.filter((t) => taskState(t, f.on_block, now, f.milestones[t.key]) === "late").length, 0);
  const toConfirm = [...onStand, ...inbound].filter((f) => f.tobt != null && tobtAction(f.tobt, predictTobt(f, now)) === "confirm").length;
  const atRisk = inbound.filter((f) => windowAtRisk(f.eta, f.std)).length;

  return (
    <div className="control">
      <div className="kpis">
        <Kpi label="On stand" value={onStand.length} />
        <Kpi label="Inbound" value={inbound.length} />
        <Kpi label="Tasks past plan" value={lateTasks} tone={lateTasks ? "bad" : "ok"} />
        <Kpi label="TOBT to confirm" value={toConfirm} tone={toConfirm ? "warn" : "ok"} />
        <Kpi label="30-min window at risk" value={atRisk} tone={atRisk ? "bad" : "ok"} />
      </div>
      <div className="control-grid">
        <div className="main">
          <Conflicts flights={flights} now={now} refresh={refresh} />
          <h2>On stand ({onStand.length})</h2>
          <div className="cards">
            {onStand.map((f) => {
              const states = TASKS.map((t) => taskState(t, f.on_block, now, f.milestones[t.key]));
              const late = states.filter((s) => s === "late").length;
              const min = Math.floor((now - f.on_block!) / MIN);
              return (
                <div key={f.id} className={`card ${late ? "late" : ""}`}>
                  <header>
                    <span><b>{f.flight_no}</b> {f.route} · Stand {f.stand}</span>
                    <span>T+{min} / {STANDARD_MIN} · STD {hhmm(f.std)}</span>
                  </header>
                  <Tobt f={f} now={now} refresh={refresh} />
                  {TASKS.map((t, i) => {
                    const m = f.milestones[t.key];
                    return (
                      <div key={t.key} className={`row ${states[i]}`} title={`planned T+${t.start}–${t.end}`}>
                        <span>{t.label}</span>
                        <span className="bar"><i style={{ width: `${(t.end / STANDARD_MIN) * 100}%` }} /></span>
                        <span>{states[i] === "done" ? hhmm(m!.finished_at!) : states[i]}</span>
                      </div>
                    );
                  })}
                  {late > 0 && <p className="alert">{late} task(s) past plan</p>}
                </div>
              );
            })}
            {onStand.length === 0 && <p className="hint">No aircraft on stand.</p>}
          </div>
        </div>
        <aside className="side panel">
          <h2>Inbound ({inbound.length})</h2>
          <ul className="inbound">
            {inbound.map((f) => {
              const risk = windowAtRisk(f.eta, f.std);
              return (
                <li key={f.id} className={risk ? "risk" : ""}>
                  <div className="top"><b>{f.flight_no}</b><span>{f.route} · Stand {f.stand}</span></div>
                  <small>STA {hhmm(f.sta)} · ETA {hhmm(f.eta)} · STD {hhmm(f.std)}</small>
                  {risk && <small className="alert">{STANDARD_MIN}-min window at risk</small>}
                  {f.tobt ? <Tobt f={f} now={now} refresh={refresh} /> : <small>TOBT not published yet</small>}
                </li>
              );
            })}
            {inbound.length === 0 && <p className="hint">No inbound flights.</p>}
          </ul>
        </aside>
      </div>
    </div>
  );
}
