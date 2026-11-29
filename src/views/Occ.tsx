import { useEffect, useState } from "react";
import { simulateTsat, type delayReport, AS_IS_LAG_MIN, DELAY_CODES, MIN, TASKS } from "../logic";
import type { AcdmEntry, MessageRow } from "../../server/db";
import { api } from "../api";
import { Kpi, Rail } from "./widgets";
import { errText, hhmm, hhmmOn, type ViewProps } from "./util";

type Section = "schedule" | "acdm" | "msgs" | "delays";

export default function Occ({ flights, refresh }: ViewProps) {
  const [section, setSection] = useState<Section>("schedule");
  const [msg, setMsg] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const [log, setLog] = useState<AcdmEntry[]>([]);
  const [outbox, setOutbox] = useState<MessageRow[]>([]);
  const [report, setReport] = useState<ReturnType<typeof delayReport> | null>(null);

  // A-CDM log and delay report change when flights change (flights prop refreshes every second)
  useEffect(() => {
    api.acdmLog().then(setLog).catch(() => {});
    api.messages().then(setOutbox).catch(() => {});
    api.delayReport().then(setReport).catch(() => {});
  }, [flights]);
  const asIsLost = (e: AcdmEntry) => simulateTsat(e.old_tobt, e.tobt, e.at + AS_IS_LAG_MIN * MIN).slotLost;
  const codeLabel = (c: string) => DELAY_CODES.find((x) => x.code === c)?.label ?? c;
  const taskLabel = (k: string) => TASKS.find((t) => t.key === k)?.label ?? k;
  const lost = log.filter((e) => e.slot_lost).length;
  const lostAsIs = log.filter(asIsLost).length;

  async function onFile(file?: File) {
    if (!file) return;
    try {
      const r = await api.importCsv(await file.text());
      setErrors(r.errors);
      setMsg(`${r.added} new flight(s) imported, ${r.existing} already existed, ${r.errors.length} line(s) rejected.`);
      await refresh();
    } catch (e) { setMsg(errText(e)); }
  }

  return (
    <div className="occ">
      <Rail value={section} onPick={setSection} items={[["schedule", "Schedule"], ["acdm", "A-CDM log"], ["msgs", "IATA messages"], ["delays", "Delay report"]]} />
      <div className="body">
      <div className="kpis">
        <Kpi label="Flights" value={flights.length} />
        <Kpi label="On stand" value={flights.filter((f) => f.on_block != null && f.off_block == null).length} />
        <Kpi label="Departed" value={flights.filter((f) => f.off_block != null).length} />
        <Kpi label="Delayed departures" value={report?.flights ?? 0} tone={report?.flights ? "warn" : "ok"} />
        <Kpi label="Slots lost (TurnSync)" value={lost} tone={lost ? "bad" : "ok"} />
        <Kpi label={`Slots As-Is would lose (+${AS_IS_LAG_MIN} min lag)`} value={lostAsIs} tone={lostAsIs ? "bad" : "ok"} />
      </div>

      {section === "schedule" && <section className="card">
        <div className="head">
          <h2>Schedule</h2>
          <div className="toolbar">
            <label className="btn">Import schedule CSV
              <input type="file" accept=".csv" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
            <button onClick={async () => { await api.resetDemo(); setMsg("Demo data reloaded."); setErrors([]); await refresh(); }}>
              Reset demo data
            </button>
          </div>
        </div>
        {msg && <p className="hint">{msg}</p>}
        {errors.map((e) => <p key={e} className="alert">{e}</p>)}
        <div className="scroll">
          <table>
            <thead><tr><th>Flight</th><th>Route</th><th>Reg</th><th>Stand</th><th>STA</th><th>ETA (edit)</th><th>STD</th><th>Pax</th><th>Bags</th></tr></thead>
            <tbody>
              {flights.map((f) => (
                <tr key={f.id}>
                  <td><b>{f.flight_no}</b></td><td>{f.route}</td><td>{f.reg}</td>
                  <td><input defaultValue={f.stand} size={4} disabled={f.off_block != null}
                    onBlur={(e) => e.target.value.trim() && e.target.value !== f.stand && api.updateFlight(f.id, f.eta, e.target.value.trim()).then(refresh).catch((x) => setMsg(errText(x)))} /></td>
                  <td>{hhmm(f.sta)}</td>
                  <td><input key={f.eta} data-tour="eta" type="time" defaultValue={hhmm(f.eta)} disabled={f.on_block != null}
                    onChange={(e) => e.target.value && api.updateFlight(f.id, hhmmOn(f.sta, e.target.value), f.stand).then(refresh).catch((x) => setMsg(errText(x)))} /></td>
                  <td>{hhmm(f.std)}</td><td>{f.pax_adult + f.pax_child + f.pax_infant}</td><td>{f.bags}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>}

      <div className="grid2">
        {section === "acdm" && <section className="card">
          <h2>A-CDM portal log (simulated)</h2>
          <div className="scroll tall">
            <table>
              <thead><tr><th>Sent</th><th>Flight</th><th>TOBT</th><th>TSAT</th><th>Source</th><th>Lost</th><th>As-Is</th></tr></thead>
              <tbody>
                {log.map((e) => (
                  <tr key={e.id}>
                    <td>{hhmm(e.at)}</td><td>{e.flight_no}</td>
                    <td>{e.old_tobt ? `${hhmm(e.old_tobt)} → ` : ""}{hhmm(e.tobt)}</td><td>{hhmm(e.tsat)}</td>
                    <td>{e.source}</td><td className={e.slot_lost ? "alert" : ""}>{e.slot_lost ? "yes" : "no"}</td>
                    <td className={asIsLost(e) ? "alert" : ""}>{asIsLost(e) ? "yes" : "no"}</td>
                  </tr>
                ))}
                {log.length === 0 && <tr><td colSpan={7} className="hint">No TOBT sent yet.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>}

        {section === "msgs" && <section className="card">
          <h2>IATA message outbox</h2>
          {outbox.length === 0 ? <p className="hint">No messages yet.</p> : (
            <div className="msgs scroll tall">{outbox.map((m) => <div key={m.id}><b>{m.type}</b> · {m.flight_no} · {hhmm(m.created_at)}<pre>{m.body}</pre></div>)}</div>
          )}
        </section>}
      </div>

      {section === "delays" && <section className="card">
        <h2>Delay report</h2>
        {!report?.flights ? <p className="hint">No delayed departures recorded yet.</p> : (
          <>
            <p className="hint">{report.flights} flight(s), {report.minutes} min</p>
            <div className="reports">
              {([["By IATA code", report.byCode, codeLabel], ["By route", report.byRoute, String], ["By overrunning task", report.byTask, taskLabel]] as const).map(([title, rows, label]) => (
                <table key={title}>
                  <thead><tr><th>{title}</th><th>Flights</th><th>Min</th></tr></thead>
                  <tbody>{rows.map((r) => <tr key={r.key}><td>{label(r.key)}</td><td>{r.flights}</td><td>{r.minutes}</td></tr>)}</tbody>
                </table>
              ))}
            </div>
          </>
        )}
      </section>}
      </div>
    </div>
  );
}
