import { useEffect, useState } from "react";
import { A321, MASS, MIN, calcLoadsheet } from "../logic";
import type { Flight, Loadsheet } from "../../server/db";
import { api } from "../api";
import Split from "./Split";
import { Meter } from "./widgets";
import { errText, hhmm, title, type ViewProps } from "./util";

const FIELDS = [["adult", "Adults"], ["child", "Children"], ["infant", "Infants"], ["bags", "Bags (ramp count)"]] as const;

function Form({ f, refresh }: { f: Flight; refresh: () => Promise<void> }) {
  // Starts from the simulated DCS figures; Load Control can change them for last-minute updates.
  const [v, setV] = useState({ adult: f.pax_adult, child: f.pax_child, infant: f.pax_infant, bags: f.bags, bag_kg: "", fuel_kg: 10_000 });
  const [notoc, setNotoc] = useState("No dangerous goods");
  const [history, setHistory] = useState<Loadsheet[]>([]);
  const [err, setErr] = useState("");
  const live = f.loadsheet;
  useEffect(() => { api.listLoadsheets(f.id).then(setHistory).catch(() => {}); }, [f.id, live?.version, live?.status]);

  const n = (x: string | number) => (x === "" ? NaN : Number(x));
  const figures = {
    adult: n(v.adult), child: n(v.child), infant: n(v.infant), bags: n(v.bags),
    bag_kg: v.bag_kg === "" ? n(v.bags) * MASS.bag : n(v.bag_kg), fuel_kg: n(v.fuel_kg),
  };
  const calc = calcLoadsheet(figures);
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value });
  const canSend = calc.ok && notoc.trim() !== "";

  async function send() {
    try { await api.sendLoadsheet(f.id, { ...figures, bag_kg: v.bag_kg === "" ? null : figures.bag_kg }, notoc.trim()); setErr(""); await refresh(); }
    catch (e) { setErr(errText(e)); }
  }

  return (
    <>
      <h2>{title(f)} · {f.reg} · STD {hhmm(f.std)}</h2>
      <div className="cols">
        <div className="card">
          <h3>Figures</h3>
          <div className="form">
            {FIELDS.map(([k, label]) => (
              <label key={k}>{label}<input type="number" min={0} value={v[k]} onChange={set(k)} /></label>
            ))}
            <label>Bag weight kg<input type="number" min={0} placeholder={`auto: bags × ${MASS.bag}`} value={v.bag_kg} onChange={set("bag_kg")} /></label>
            <label>Take-off fuel kg<input type="number" min={0} value={v.fuel_kg} onChange={set("fuel_kg")} /></label>
            <label className="wide">NOTOC<input maxLength={500} value={notoc} onChange={(e) => setNotoc(e.target.value)} /></label>
          </div>
        </div>
        <div className="card">
          <h3>Result</h3>
          <Meter label="ZFW" value={calc.zfw} max={A321.mzfw} />
          <Meter label="TOW" value={calc.tow} max={A321.mtow} />
          <p className="hint">Passengers {calc.pax_kg} kg · seats {Number(v.adult) + Number(v.child)} / {A321.seats}</p>
          {calc.issues.map((i) => <p key={i} className="alert">{i}</p>)}
          {live?.status === "signed" && <p className="alert">v{live.version} is signed by {live.signed_by}. Sending a new version voids that signature.</p>}
          {err && <p className="alert">{err}</p>}
          <button data-tour="send" className="big go" disabled={!canSend} onClick={send}>Send to captain's EFB</button>
        </div>
      </div>
      <div className="card">
        <h3>Versions</h3>
        <table>
          <thead><tr><th>Version</th><th>Sent</th><th>ZFW</th><th>TOW</th><th>Status</th></tr></thead>
          <tbody>
            {history.map((h) => (
              <tr key={h.id}><td>v{h.version}</td><td>{hhmm(h.sent_at)}</td><td>{h.zfw}</td><td>{h.tow}</td>
                <td>{h.status}{h.signed_by ? ` · ${h.signed_by} ${hhmm(h.signed_at!)}` : ""}</td></tr>
            ))}
            {history.length === 0 && <tr><td colSpan={5} className="hint">No loadsheet sent yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

export default function LoadControl({ flights, now, refresh }: ViewProps) {
  const active = flights.filter((f) => f.off_block == null && f.std - now < 90 * MIN);
  const [id, setId] = useState<number | null>(null);
  const f = active.find((x) => x.id === id) ?? null;
  return (
    <Split title="Loadsheets" items={active} id={f?.id ?? null} onPick={setId} now={now} card={(x) => ({ sub: x.loadsheet ? `v${x.loadsheet.version} ${x.loadsheet.status}` : "no loadsheet" })}>
      {f && <Form key={f.id} f={f} refresh={refresh} />}
    </Split>
  );
}
