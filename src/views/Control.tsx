import { useEffect, useState } from "react";
import { MIN, STAGES, STANDARD_MIN, TASKS, findConflicts, managedWindows, planReassign, predictTobt, rampEvents, stageOf, taskState, tobtAction, windowAtRisk, type Booking, type Resource } from "../logic";
import type { AuditEntry, Flight } from "../../server/db";
import { api } from "../api";
import { PlaneIcon } from "../icons";
import Split from "./Split";
import { errText, fno, hhmm, initials, title, type ViewProps } from "./util";

type Tab = "summary" | "tasks" | "docs";

// Everything that makes a turnaround need attention, as short sentences.
function risks(f: Flight, now: number) {
  const out: string[] = [];
  const late = f.on_block != null ? TASKS.filter((t) => taskState(t, f.on_block, now, f.milestones[t.key]) === "late") : [];
  if (late.length) out.push(`${late[0].label} past plan${late.length > 1 ? ` (+${late.length - 1})` : ""}`);
  if (f.off_block == null && f.tobt != null && tobtAction(f.tobt, predictTobt(f, now)) === "confirm") out.push("TOBT change to confirm");
  if (f.on_block == null && windowAtRisk(f.eta, f.std)) out.push(`${STANDARD_MIN}-min window at risk`);
  return out;
}
const delta = (f: Flight, now: number) => Math.round((predictTobt(f, now) - f.std) / MIN);

function Gantt({ f, now }: { f: Flight; now: number }) {
  const base = f.on_block ?? f.eta;
  const end = Math.max(f.std, predictTobt(f, now)) + 10 * MIN;
  const pos = (t: number) => `${Math.min(100, Math.max(0, ((t - base) / (end - base)) * 100))}%`;
  const ticks: number[] = [];
  const step = Math.ceil((end - base) / (5 * MIN) / 6) * 5 * MIN; // about six labels, on 5-minute marks, so they never overlap on a phone
  for (let t = Math.ceil(base / step) * step; t <= end; t += step) ticks.push(t);
  const label: Record<string, string> = { pending: "Planned", running: "In progress", done: "Done", late: "Late" };
  return (
    <section className="card">
      <div className="split2"><h3>Task progress · {f.on_block != null ? `T+${Math.floor((now - f.on_block) / MIN)} min` : "not on-block"}</h3>
        <small className="legend"><i className="plan" />Plan <i className="act" />Actual <i className="over" />Over plan</small></div>
      <div className="gantt">
        <div className="g-row g-head"><span>Task · team</span>
          <span className="track">{ticks.map((t) => <small key={t} style={{ left: pos(t) }}>{hhmm(t)}</small>)}</span><span>Status</span></div>
        {TASKS.map((t) => {
          const m = f.milestones[t.key];
          const s = taskState(t, f.on_block, now, m);
          const ps = base + t.start * MIN, pe = base + t.end * MIN;
          const a0 = m?.started_at, a1 = m?.finished_at ?? (a0 != null ? now : null);
          const w = (x: number, y: number) => `${Math.max(0, ((y - x) / (end - base)) * 100)}%`;
          return (
            <div key={t.key} className="g-row">
              <span><b>{t.label}</b><small>{t.team} · {hhmm(ps)}–{hhmm(pe)}</small></span>
              <span className="track">
                <i className="plan" style={{ left: pos(ps), width: w(ps, pe) }} />
                {a0 != null && a1 != null && <i className="act" style={{ left: pos(a0), width: w(a0, Math.min(a1, pe)) }} />}
                {a0 != null && a1 != null && a1 > pe && <i className="over" style={{ left: pos(Math.max(a0, pe)), width: w(Math.max(a0, pe), a1) }} />}
                {now >= base && now <= end && <i className="now" style={{ left: pos(now) }} />}
              </span>
              <span><em className={`st ${s}`}>{label[s]}</em></span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Detail({ f, now, refresh, res, book }: { f: Flight; now: number; refresh: () => Promise<void>; res: Resource[]; book: Booking[] } ) {
  const [tab, setTab] = useState<Tab>("summary");
  const [events, setEvents] = useState<AuditEntry[]>([]);
  const [err, setErr] = useState("");
  useEffect(() => { api.timeline(f.id).then(setEvents).catch(() => {}); }, [f.id, f.tobt, f.on_block, f.off_block, f.loadsheet?.version, f.loadsheet?.status, JSON.stringify(f.milestones)]);

  const p = predictTobt(f, now);
  const d = delta(f, now);
  const stage = stageOf(f);
  const needs = f.tobt != null && tobtAction(f.tobt, p) === "confirm";
  const alerts = risks(f, now);
  const mine = book.filter((b) => b.flight_id === f.id).map((b) => res.find((r) => r.id === b.resource_id)).filter((r): r is Resource => !!r);
  const next = rampEvents(f, now).next;
  const ls = f.loadsheet;
  const fix = (p: Promise<unknown>) => p.then(refresh).then(() => setErr(""), (e) => setErr(errText(e)));
  const worst = f.on_block == null ? "Waiting for on-block" : alerts[0] ?? (TASKS.find((t) => f.milestones[t.key]?.started_at != null && f.milestones[t.key]?.finished_at == null)?.label + " running on plan");

  return (
    <>
      <div className="toolbar2">
        <button data-tour="confirm" disabled={!needs} onClick={() => fix(api.confirmTobt(f.id))}>✓ Confirm TOBT{needs ? ` ${hhmm(p)}` : ""}</button>
        <span className="spacer" />
        <span className="conn plain"><i />A-CDM simulated</span>
        <b className="clock">{new Date(now).toTimeString().slice(0, 8)}</b>
      </div>
      {err && <p className="alert">{err}</p>}
      <section className="card fhead">
        <div className="top">
          <span className="plane"><PlaneIcon /></span>
          <div><h2>{title(f)}</h2><small>Turnaround · {f.ac_type} · Stand {f.stand}</small></div>
          <dl className="times">
            <div><dd>{f.on_block ? hhmm(f.on_block) : "—"}</dd><dt>On-block</dt></div>
            <div><dd>{hhmm(f.std)}</dd><dt>STD</dt></div>
            <div><dd>{hhmm(p)}</dd><dt>Predicted TOBT</dt></div>
            <div><dd>{f.tobt ? hhmm(f.tobt) : "—"}</dd><dt>TOBT at A-CDM</dt></div>
          </dl>
        </div>
        <div className="stages">
          <div className="lead"><b>Turnaround process</b><small>{f.on_block ? `Active for ${Math.floor((now - f.on_block) / MIN)} min` : "Not on-block yet"}</small></div>
          <ol>{STAGES.map((s, i) => <li key={s} className={i < stage ? "past" : i === stage ? "now" : ""}><i />{s}</li>)}</ol>
        </div>
        <div className="tabs2" role="tablist">
          {([["summary", "Summary"], ["tasks", "Tasks & GSE"], ["docs", "Documents"]] as [Tab, string][]).map(([k, l]) =>
            <button key={k} role="tab" aria-selected={k === tab} className={k === tab ? "on" : ""} onClick={() => setTab(k)}>{l}</button>)}
        </div>
      </section>

      {tab === "summary" && (
        <>
          <div className="two">
            <section className="card">
              <h3>TURNAROUND</h3>
              <dl className="kv">
                <dt>Flight</dt><dd>{title(f)}</dd>
                <dt>Aircraft</dt><dd>{f.ac_type} · {f.reg}</dd>
                <dt>Stand</dt><dd>{f.stand}</dd>
                <dt>Inbound</dt><dd>{f.on_block ? `on-block ${hhmm(f.on_block)}` : `STA ${hhmm(f.sta)} · ETA ${hhmm(f.eta)}`}</dd>
                <dt>Fuel truck</dt><dd>{mine.find((r) => r.type === "Fuel truck")?.name ?? "—"}</dd>
                <dt>Loadsheet</dt><dd>{ls ? `v${ls.version} ${ls.status}` : "none yet"}</dd>
              </dl>
            </section>
            <div className="stack">
              <section className="card">
                <div className="split2"><h3>Up next</h3><small>{alerts.length ? `${alerts.length} open action(s)` : "no open actions"}</small></div>
                <p className="next">{next.label} · plan {hhmm(next.plan)}</p>
                {alerts.length ? alerts.map((a) => <p key={a} className="warnbox"><b>{a}</b></p>)
                  : <p><b>No action needed</b><small>System is sending updates automatically</small>TOBT updates within 5 minutes go to A-CDM without manual re-keying.</p>}
              </section>
              <section className="card">
                <div className="split2"><h3>Timeline</h3><small>newest first</small></div>
                <ul className="tl">
                  {events.map((e) => (
                    <li key={e.id}><span className="avatar sm">{initials(e.actor)}</span><span><b>{e.actor}</b><small>{e.detail}</small></span><small>{hhmm(e.at)}</small></li>
                  ))}
                  {events.length === 0 && <li><small>Nothing recorded yet.</small></li>}
                </ul>
              </section>
            </div>
          </div>
          <section className="card">
            <h3>TOBT prediction</h3>
            <div className="ring-row">
              <div className={`ring ${d <= 0 ? "ok" : d <= 5 ? "warn" : "bad"}`}>{d > 0 ? `+${d}` : d}</div>
              <div><b>{d <= 0 ? "On time" : `${d} min late`}</b><small>vs STD {hhmm(f.std)} · min</small><small>{f.tsat ? `TSAT ${hhmm(f.tsat)}` : "TSAT not yet issued"}</small></div>
            </div>
            <p className="hint">▲ {worst}</p>
            <small className="hint">Predicted from live ramp milestones. Changes up to 5 min go to A-CDM automatically.</small>
          </section>
          <section className="card">
            <h3>Documents</h3>
            <dl className="kv wide">
              <dt>eLoadsheet</dt><dd>{!ls ? "Waiting for final figures" : ls.status === "signed" ? `v${ls.version} signed by ${ls.signed_by}` : `v${ls.version} sent, awaiting captain`}</dd>
              <dt>NOTOC</dt><dd>{ls ? ls.notoc : "—"}</dd>
            </dl>
          </section>
          <Gantt f={f} now={now} />
        </>
      )}
      {tab === "tasks" && (
        <>
          <Gantt f={f} now={now} />
          <section className="card">
            <h3>Staff &amp; GSE assigned ({mine.length})</h3>
            <table><thead><tr><th>Kind</th><th>Type</th><th>Name</th></tr></thead>
              <tbody>{mine.map((r) => <tr key={r.id}><td>{r.kind}</td><td>{r.type}</td><td>{r.name}</td></tr>)}
                {mine.length === 0 && <tr><td colSpan={3} className="hint">Allocated once the flight is within 90 minutes of STD.</td></tr>}</tbody></table>
          </section>
        </>
      )}
      {tab === "docs" && <Docs f={f} />}
    </>
  );
}

function Docs({ f }: { f: Flight }) {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof api.listLoadsheets>>>([]);
  useEffect(() => { api.listLoadsheets(f.id).then(setRows).catch(() => {}); }, [f.id, f.loadsheet?.version, f.loadsheet?.status]);
  return (
    <section className="card">
      <h3>eLoadsheet versions</h3>
      <table><thead><tr><th>Version</th><th>Sent</th><th>ZFW</th><th>TOW</th><th>Status</th><th>NOTOC</th></tr></thead>
        <tbody>{rows.map((h) => <tr key={h.id}><td>v{h.version}</td><td>{hhmm(h.sent_at)}</td><td>{h.zfw}</td><td>{h.tow}</td>
          <td>{h.status}{h.signed_by ? ` · ${h.signed_by} ${hhmm(h.signed_at!)}` : ""}</td><td>{h.notoc}</td></tr>)}
          {rows.length === 0 && <tr><td colSpan={6} className="hint">No loadsheet sent yet.</td></tr>}</tbody></table>
    </section>
  );
}

export default function Control({ flights, now, refresh }: ViewProps) {
  const [id, setId] = useState<number | null>(null);
  const [res, setRes] = useState<Resource[]>([]);
  const [book, setBook] = useState<Booking[]>([]);
  const [msg, setMsg] = useState("");
  useEffect(() => { api.resources().then((r) => { setRes(r.resources); setBook(r.bookings); }).catch(() => {}); }, [flights]);
  const active = flights.filter((f) => f.off_block == null);
  const f = active.find((x) => x.id === id) ?? null;
  const win = managedWindows(flights, now);
  const conflicts = findConflicts(book, win);
  const plan = planReassign(conflicts, res, book, win);
  const no = (i: number) => fno(flights.find((x) => x.id === i) ?? { flight_no: String(i) });

  async function reassign() {
    try { const r = await api.reassign(); setMsg(`${r.moved} resource(s) re-assigned${r.unresolved ? `, ${r.unresolved} clash(es) without a free resource` : ""}.`); await refresh(); }
    catch (e) { setMsg(errText(e)); }
  }

  return (
    <>
      {(conflicts.length > 0 || msg) && (
        <div className="conflicts">
          <div>
            {[...new Set(conflicts.map((c) => `${no(c.flight_id)} clashes with ${no(c.other_flight_id)}`))].map((k) => <p key={k} className="alert">{k}</p>)}
            {plan.unresolved.length > 0 && <p className="alert">{plan.unresolved.length} clash(es) have no free resource of the same type.</p>}
            {msg && <small>{msg}</small>}
          </div>
          <button className="primary" disabled={!plan.moves.length} onClick={reassign}>⇄ Re-assign GSE ({plan.moves.length})</button>
        </div>
      )}
      <Split
        title="My turnarounds" items={active} id={f?.id ?? null} onPick={setId} now={now} groups={["At risk", "On track"]}
        card={(x) => {
          const r = risks(x, now), d = delta(x, now), n = rampEvents(x, now).next;
          return { group: r.length ? "At risk" : "On track", sub: r[0] ?? (x.on_block ? `TOBT ${x.tobt ? hhmm(x.tobt) : "—"}` : `ETA ${hhmm(x.eta)}`),
            pill: { text: d > 0 ? `+${d}` : String(d), tone: d > 5 ? "bad" : d > 0 ? "warn" : "ok" }, chip: { text: n.label, time: n.plan } };
        }}
      >
        {f && <Detail key={f.id} f={f} now={now} refresh={refresh} res={res} book={book} />}
      </Split>
    </>
  );
}
