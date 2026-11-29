import { useEffect, useState } from "react";
import { A321, MASS, type LoadFigures } from "../logic";
import { api } from "../api";
import { DocIcon } from "../icons";
import Split from "./Split";
import { errText, hhmm, title, type ViewProps } from "./util";

const kg = (n: number) => n.toLocaleString("en-US");

export default function Captain({ flights, now, refresh }: ViewProps) {
  const withLs = flights.filter((f) => f.off_block == null && f.loadsheet);
  const [id, setId] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [valid, setValid] = useState<boolean | null>(null);
  const f = withLs.find((x) => x.id === id) ?? null;
  const ls = f?.loadsheet;
  useEffect(() => {
    setValid(null);
    if (f && ls?.status === "signed") api.loadsheetValid(f.id).then(setValid).catch(() => {});
  }, [f?.id, ls?.version, ls?.status]);

  const fig: LoadFigures | null = ls ? JSON.parse(ls.figures) : null;
  const ok = ls != null && ls.zfw <= A321.mzfw && ls.tow <= A321.mtow;
  const dg = ls != null && !/^no dangerous goods/i.test(ls.notoc.trim());
  return (
    <Split title="Documents" items={withLs} id={f?.id ?? null} now={now} onPick={(i) => { setId(i); setErr(""); }}
      card={(x) => ({ sub: `v${x.loadsheet!.version} ${x.loadsheet!.status}` })}
      note={withLs.length === 0 ? "Waiting for Load Control to send a loadsheet." : undefined}>
      {f && ls && fig && (
        <div className="efb">
          <section className="card fhead">
            <div className="top">
              <span className="plane"><DocIcon /></span>
              <div><h2>Loadsheet · {title(f)}</h2><small>{f.ac_type} {f.reg} · Stand {f.stand} · STD {hhmm(f.std)} · prepared by Load Control</small></div>
              <span className="pill info">Edition {ls.version} · issued {hhmm(ls.sent_at)}</span>
            </div>
          </section>
          <div className="two efb-grid">
            <section className="card">
              <table className="lim">
                <thead><tr><th>Item</th><th>Value (kg)</th><th>Limit</th></tr></thead>
                <tbody>
                  <tr><td>Passengers (A/C/I)</td><td><b>{fig.adult}/{fig.child}/{fig.infant} = {fig.adult + fig.child + fig.infant}</b></td><td>{A321.seats} seats</td></tr>
                  <tr><td>Baggage (pcs / kg)</td><td><b>{fig.bags} / {kg(fig.bag_kg)}</b></td><td /></tr>
                  <tr><td>Passenger weight</td><td><b>{kg(fig.adult * MASS.adult + fig.child * MASS.child + fig.infant * MASS.infant)}</b></td><td /></tr>
                  <tr><td>Zero fuel weight</td><td><b>{kg(ls.zfw)}</b></td><td>max {kg(A321.mzfw)}</td></tr>
                  <tr><td>Take-off fuel</td><td><b>{kg(fig.fuel_kg)}</b></td><td /></tr>
                  <tr><td>Take-off weight</td><td><b>{kg(ls.tow)}</b></td><td>max {kg(A321.mtow)}</td></tr>
                </tbody>
              </table>
              <footer className="foot"><b className={ok ? "okc" : "bad"}>{ok ? "✓ All limits within envelope" : "Limit exceeded"}</b><small>Passenger and bag counts from DCS (simulated) and the ramp, entered by Load Control</small></footer>
            </section>
            <div className="stack">
              <section className="card">
                <div className="split2"><h3>NOTOC</h3><span className={`pill ${dg ? "warn" : "ok"}`}>{dg ? "DG item" : "No DG"}</span></div>
                <p>{ls.notoc}</p>
              </section>
              <section className="card">
                <h3>Captain acceptance</h3>
                {ls.status === "sent" ? (
                  <>
                    <p className="hint">Review the figures and NOTOC, then sign. Signing with the account you are signed in as. No paper walk-out to the aircraft.</p>
                    {err && <p className="alert">{err}</p>}
                    <button data-tour="sign" className="big blue" onClick={() => api.signLoadsheet(f.id, ls.id).then(refresh).then(() => setErr(""), (e) => setErr(errText(e)))}>Accept &amp; sign edition {ls.version}</button>
                  </>
                ) : (
                  <>
                    <p>Signed by <b>{ls.signed_by}</b> at {hhmm(ls.signed_at!)}.</p>
                    <p>Signature {valid == null ? "…" : valid ? <b className="okc">valid</b> : <b className="bad">INVALID: document changed after signing</b>}</p>
                    <small className="hash">sha256 {ls.sig_hash}</small>
                  </>
                )}
              </section>
            </div>
          </div>
        </div>
      )}
    </Split>
  );
}
