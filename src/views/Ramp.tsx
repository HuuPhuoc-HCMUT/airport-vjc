import { useState } from "react";
import { DELAY_CODES, DELAY_THRESHOLD_MIN, MIN, TASKS, rampEvents, suggestDelayCode, taskState, type RampEvent } from "../logic";
import type { Flight } from "../../server/db";
import { api } from "../api";
import { RefreshIcon, PlaneIcon } from "../icons";
import Split from "./Split";
import { errText, fno, arrow, hhmm, type ViewProps } from "./util";

function status(f: Flight, now: number) {
  if (f.on_block == null) return `Inbound · STA ${hhmm(f.sta)}`;
  const late = TASKS.filter((t) => taskState(t, f.on_block, now, f.milestones[t.key]) === "late").length;
  return `T+${Math.floor((now - f.on_block) / MIN)}${late ? ` · ${late} late` : ""}`;
}

export default function Ramp({ flights, now, refresh }: ViewProps) {
  const [id, setId] = useState<number | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [err, setErr] = useState("");
  const [pending, setPending] = useState<{ at: number; code: string } | null>(null); // late off-block waiting for its delay code
  const active = flights.filter((f) => f.off_block == null);
  const f = active.find((x) => x.id === id) ?? null;
  const act = (p: Promise<unknown>) => p.then(refresh).then(() => setErr(""), (e) => setErr(errText(e))); // the server time-stamps every tap

  async function sync() {
    setSyncing(true);
    try { await refresh(); } finally { setSyncing(false); }
  }

  function offBlock() {
    if (!f) return;
    const at = Date.now();
    if (at - f.std > DELAY_THRESHOLD_MIN * MIN) return setPending({ at, code: suggestDelayCode(f, at) });
    act(api.recordDeparture(f.id)).then(() => setId(null));
  }

  function record(e: RampEvent) {
    if (!f) return;
    if (e.kind === "on_block") act(api.setOnBlock(f.id));
    else if (e.kind === "start") act(api.startTask(f.id, e.task!));
    else if (e.kind === "finish") act(api.finishTask(f.id, e.task!));
    else offBlock();
  }

  const ev = f ? rampEvents(f, now) : null;
  const lateTasks = f?.on_block != null ? TASKS.filter((t) => taskState(t, f.on_block, now, f.milestones[t.key]) === "late") : [];

  return (
    <Split
      title="Turnarounds" items={active} id={f?.id ?? null} now={now} onPick={(i) => { setId(i); setPending(null); setErr(""); }}
      card={(x) => { const n = rampEvents(x, now).next; return { sub: status(x, now), chip: { text: n.label, time: n.plan } }; }}
      tools={<button className="icon" onClick={sync} aria-label="Sync now" title="Sync now"><span className={syncing ? "spin" : ""}><RefreshIcon /></span></button>}
    >
      {f && ev && (
        <div className="ramp">
          <div className="rhead">
            <span className="plane"><PlaneIcon /></span>
            <div><h2>{fno(f)} · {arrow(f.route)}</h2><small>Stand {f.stand} · {f.ac_type} · {f.reg}</small></div>
            <div className="tobt"><b>{f.tobt ? hhmm(f.tobt) : "—"}</b><small>TOBT</small></div>
          </div>
          <div className="card">
            <div className="split2"><h3>Next milestone</h3><small>plan {hhmm(ev.next.plan)}</small></div>
            {pending ? (
              <div className="delaybox">
                <p className="alert">Off-block {Math.round((pending.at - f.std) / MIN)} min after STD. Select the delay code.</p>
                <select value={pending.code} onChange={(e) => setPending({ ...pending, code: e.target.value })}>
                  {DELAY_CODES.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.label}</option>)}
                </select>
                <button className="big stop" onClick={() => act(api.recordDeparture(f.id, pending.code)).then(() => { setPending(null); setId(null); })}>Confirm off-block</button>
                <button onClick={() => setPending(null)}>Cancel</button>
              </div>
            ) : (
              <button data-tour={`next ${ev.next.key}`} className={`big ${ev.next.kind === "off_block" ? "stop" : "blue"}`} onClick={() => record(ev.next)}>{ev.next.label}</button>
            )}
            <small className="hint">One tap, time-stamped to dashboard, OCC, A-CDM</small>
          </div>
          {err && <p className="alert">{err}</p>}
          {lateTasks.slice(0, 2).map((t) => (
            <div key={t.key} className="warnbox"><b>{t.label} past plan</b><span>planned end {hhmm(f.on_block! + t.end * MIN)}</span></div>
          ))}
          <h3>Turnaround checklist</h3>
          <ul className="checks">
            {ev.events.map((e) => {
              const isNext = e.key === ev.next.key;
              const can = e.at == null && (f.on_block != null || e.kind === "on_block");
              return (
                <li key={e.key} className={`${e.at != null ? "done" : isNext ? "next" : e.late ? "late" : ""}`}>
                  <i aria-hidden="true">{e.at != null ? "✓" : ""}</i>
                  <span>{e.label}</span>
                  <span className="when"><b>{hhmm(e.at ?? e.plan)}</b>
                    {e.at != null ? <small className="ok">synced</small>
                      : isNext ? <small>next</small>
                      : can ? <button data-tour={e.key} className="mini" onClick={() => record(e)}>Record</button>
                      : <small>{e.late ? "late" : "planned"}</small>}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Split>
  );
}
