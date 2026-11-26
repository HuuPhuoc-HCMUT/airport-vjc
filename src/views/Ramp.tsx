import { useState } from "react";
import { TASKS, DELAY_CODES, DELAY_THRESHOLD_MIN, MIN, taskState, suggestDelayCode, worstOverrun } from "../logic";
import { setOnBlock, startTask, finishTask, recordDeparture, type Flight } from "../db";
import { RefreshIcon } from "../icons";
import Split from "./Split";
import { hhmm, type ViewProps } from "./util";

function status(f: Flight, now: number) {
  if (f.on_block == null) return `Inbound · STA ${hhmm(f.sta)}`;
  const late = TASKS.filter((t) => taskState(t, f.on_block, now, f.milestones[t.key]) === "late").length;
  return `T+${Math.floor((now - f.on_block) / MIN)}${late ? ` · ${late} late` : ""}`;
}

export default function Ramp({ flights, now, refresh }: ViewProps) {
  const [id, setId] = useState<number | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [pending, setPending] = useState<{ at: number; code: string } | null>(null); // late off-block waiting for its delay code
  const active = flights.filter((f) => f.off_block == null);
  const f = active.find((x) => x.id === id) ?? null;
  const act = (p: Promise<void>) => p.then(refresh); // every tap is time-stamped by the caller with Date.now()

  async function sync() {
    setSyncing(true);
    try { await refresh(); } finally { setSyncing(false); }
  }

  function offBlock() {
    if (!f) return;
    const at = Date.now();
    if (at - f.std > DELAY_THRESHOLD_MIN * MIN) return setPending({ at, code: suggestDelayCode(f, at) });
    act(recordDeparture(f, at)).then(() => setId(null));
  }

  function confirmDelay() {
    if (!f || !pending) return;
    const delay = { code: pending.code, minutes: Math.round((pending.at - f.std) / MIN), task: worstOverrun(f, pending.at), note: "" };
    act(recordDeparture(f, pending.at, delay)).then(() => { setPending(null); setId(null); });
  }

  return (
    <Split
      items={active} id={f?.id ?? null} onPick={(i) => { setId(i); setPending(null); }} sub={(x) => status(x, now)}
      tools={<button className="icon" onClick={sync} aria-label="Sync now" title="Sync now"><span className={syncing ? "spin" : ""}><RefreshIcon /></span></button>}
    >
      {f && (
        <>
          <h2>{f.flight_no} · {f.route} · {f.reg} · Stand {f.stand}</h2>
          {f.on_block == null ? (
            <button className="big go" onClick={() => act(setOnBlock(f, Date.now()))}>On-block</button>
          ) : (
            <>
              <p className="hint">On-block {hhmm(f.on_block)} · STD {hhmm(f.std)}</p>
              <div className="tasks">
                {TASKS.map((t) => {
                  const m = f.milestones[t.key];
                  const s = taskState(t, f.on_block, now, m);
                  return (
                    <div key={t.key} className={`task ${s}`}>
                      <div><b>{t.label}</b><small>{t.team} · plan T+{t.start}–{t.end}</small></div>
                      {s === "done" ? <span>✓ {hhmm(m!.finished_at!)}</span>
                        : m?.started_at != null || s === "running"
                          ? <button onClick={() => act(finishTask(f, t.key, Date.now()))}>Finish</button>
                          : <button onClick={() => act(startTask(f, t.key, Date.now()))}>Start</button>}
                    </div>
                  );
                })}
              </div>
              <div className="offbar">
                {pending ? (
                  <div className="delaybox">
                    <p className="alert">Off-block {Math.round((pending.at - f.std) / MIN)} min after STD. Select the delay code.</p>
                    <select value={pending.code} onChange={(e) => setPending({ ...pending, code: e.target.value })}>
                      {DELAY_CODES.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.label}</option>)}
                    </select>
                    <button className="big stop" onClick={confirmDelay}>Confirm off-block</button>
                    <button onClick={() => setPending(null)}>Cancel</button>
                  </div>
                ) : (
                  <button className="big stop" onClick={offBlock}>Off-block</button>
                )}
              </div>
            </>
          )}
        </>
      )}
    </Split>
  );
}
