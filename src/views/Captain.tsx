import { useEffect, useState } from "react";
import { A321, verifySignature, type LoadFigures } from "../logic";
import { signLoadsheet } from "../db";
import { getUser } from "../session";
import Split from "./Split";
import { Meter } from "./widgets";
import { hhmm, type ViewProps } from "./util";

export default function Captain({ flights }: ViewProps) {
  const withLs = flights.filter((f) => f.off_block == null && f.loadsheet);
  const [id, setId] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [valid, setValid] = useState<boolean | null>(null);
  const f = withLs.find((x) => x.id === id) ?? null;
  const ls = f?.loadsheet;
  useEffect(() => {
    setValid(null);
    if (f && ls?.status === "signed") verifySignature({ flight_no: f.flight_no, ...ls }).then(setValid);
  }, [f?.id, ls?.version, ls?.status]);

  const fig: LoadFigures | null = ls ? JSON.parse(ls.figures) : null;
  return (
    <Split items={withLs} id={f?.id ?? null} onPick={(i) => { setId(i); setErr(""); }} sub={(x) => `v${x.loadsheet!.version} ${x.loadsheet!.status}`}
      note={withLs.length === 0 ? "Waiting for Load Control to send a loadsheet." : undefined}>
      {f && ls && fig && (
        <>
          <h2>Loadsheet {f.flight_no} v{ls.version} · {f.route} · {f.reg}</h2>
          <div className="cols">
            <div className="panel">
              <h3>Loadsheet</h3>
              <Meter label="ZFW" value={ls.zfw} max={A321.mzfw} />
              <Meter label="TOW" value={ls.tow} max={A321.mtow} />
              <table className="calc">
                <tbody>
                  <tr><td>Adults / children / infants</td><td>{fig.adult} / {fig.child} / {fig.infant}</td></tr>
                  <tr><td>Bags</td><td>{fig.bags} ({fig.bag_kg} kg)</td></tr>
                  <tr><td>Take-off fuel</td><td>{fig.fuel_kg} kg</td></tr>
                  <tr><td>NOTOC</td><td>{ls.notoc}</td></tr>
                </tbody>
              </table>
            </div>
            <div className="panel">
              <h3>Signature</h3>
              {ls.status === "sent" && (
                <div className="delaybox">
                  <p className="hint">Awaiting your signature. Signing as <b>{getUser()?.username}</b>.</p>
                  {err && <p className="alert">{err}</p>}
                  <button className="big go" onClick={() => signLoadsheet(f, ls).then(() => setErr("")).catch((e) => setErr(String(e.message ?? e)))}>
                    Sign loadsheet
                  </button>
                </div>
              )}
              {ls.status === "signed" && (
                <>
                  <p>Signed by <b>{ls.signed_by}</b> at {hhmm(ls.signed_at!)}.</p>
                  <p>Signature {valid == null ? "…" : valid ? <b style={{ color: "var(--ok)" }}>valid</b> : <b className="alert">INVALID: document changed after signing</b>}</p>
                  <small className="hash">sha256 {ls.sig_hash}</small>
                </>
              )}
            </div>
          </div>
        </>
      )}
    </Split>
  );
}
