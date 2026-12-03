import { Avatar, Badge, Card, CardHeader, MessageBar, MessageBarBody, Spinner } from "@fluentui/react-components";
import { Signature20Regular } from "@fluentui/react-icons";
import { ErrorNotice } from "./widgets";
import { Table, TableHeader, TableBody, TableRow, TableHeaderCell, TableCell } from "@fluentui/react-components";
import { Button } from "@fluentui/react-components";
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
          <Card className="card">
            <CardHeader image={<Avatar size={40} color="brand" icon={<DocIcon />} aria-hidden="true" />}
              header={<h2>Loadsheet · {title(f)}</h2>}
              description={`${f.ac_type} ${f.reg} · Stand ${f.stand} · STD ${hhmm(f.std)} · prepared by Load Control`} />
            <Badge appearance="tint" color="informative">Edition {ls.version} · issued {hhmm(ls.sent_at)}</Badge>
          </Card>
          <div className="two efb-grid">
            <Card className="card">
              <Table className="lim">
                <TableHeader><TableRow><TableHeaderCell>Item</TableHeaderCell><TableHeaderCell>Value (kg)</TableHeaderCell><TableHeaderCell>Limit</TableHeaderCell></TableRow></TableHeader>
                <TableBody>
                  <TableRow><TableCell>Passengers (A/C/I)</TableCell><TableCell><b>{fig.adult}/{fig.child}/{fig.infant} = {fig.adult + fig.child + fig.infant}</b></TableCell><TableCell>{A321.seats} seats</TableCell></TableRow>
                  <TableRow><TableCell>Baggage (pcs / kg)</TableCell><TableCell><b>{fig.bags} / {kg(fig.bag_kg)}</b></TableCell><TableCell /></TableRow>
                  <TableRow><TableCell>Passenger weight</TableCell><TableCell><b>{kg(fig.adult * MASS.adult + fig.child * MASS.child + fig.infant * MASS.infant)}</b></TableCell><TableCell /></TableRow>
                  <TableRow><TableCell>Zero fuel weight</TableCell><TableCell><b>{kg(ls.zfw)}</b></TableCell><TableCell>max {kg(A321.mzfw)}</TableCell></TableRow>
                  <TableRow><TableCell>Take-off fuel</TableCell><TableCell><b>{kg(fig.fuel_kg)}</b></TableCell><TableCell /></TableRow>
                  <TableRow><TableCell>Take-off weight</TableCell><TableCell><b>{kg(ls.tow)}</b></TableCell><TableCell>max {kg(A321.mtow)}</TableCell></TableRow>
                </TableBody>
              </Table>
              <footer className="foot"><MessageBar intent={ok ? "success" : "error"}><MessageBarBody>{ok ? "All limits within envelope" : "Limit exceeded"}</MessageBarBody></MessageBar><small>Passenger and bag counts from DCS (simulated) and the ramp, entered by Load Control</small></footer>
            </Card>
            <div className="stack">
              <Card className="card">
                <div className="split2"><h3>NOTOC</h3><Badge appearance="tint" color={dg ? "warning" : "success"}>{dg ? "DG item" : "No DG"}</Badge></div>
                <p>{ls.notoc}</p>
              </Card>
              <Card className="card">
                <h3>Captain acceptance</h3>
                {ls.status === "sent" ? (
                  <>
                    <p className="hint">Review the figures and NOTOC, then sign. Signing with the account you are signed in as. No paper walk-out to the aircraft.</p>
                    {err && <ErrorNotice>{err}</ErrorNotice>}
                    <Button data-tour="sign" appearance="primary" size="large" className="big" icon={<Signature20Regular />} onClick={() => api.signLoadsheet(f.id, ls.id).then(refresh).then(() => setErr(""), (e) => setErr(errText(e)))}>Accept &amp; sign edition {ls.version}</Button>
                  </>
                ) : (
                  <>
                    <p>Signed by <b>{ls.signed_by}</b> at {hhmm(ls.signed_at!)}.</p>
                    {valid == null ? <Spinner size="tiny" label="Verifying signature" /> : <MessageBar intent={valid ? "success" : "error"}><MessageBarBody>{valid ? "Signature valid" : "INVALID: document changed after signing"}</MessageBarBody></MessageBar>}
                    <small className="hash">sha256 {ls.sig_hash}</small>
                  </>
                )}
              </Card>
            </div>
          </div>
        </div>
      )}
    </Split>
  );
}
