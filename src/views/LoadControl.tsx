import { Badge, Card, MessageBar, MessageBarBody, Textarea } from "@fluentui/react-components";
import { Send20Regular } from "@fluentui/react-icons";
import { ErrorNotice } from "./widgets";
import { Field, Input } from "@fluentui/react-components";
import { Table, TableHeader, TableBody, TableRow, TableHeaderCell, TableCell } from "@fluentui/react-components";
import { Button } from "@fluentui/react-components";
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
        <Card className="card">
          <h3>Figures</h3>
          <div className="form">
            {FIELDS.map(([k, label]) => (
              <Field key={k} label={label}><Input type="number" min={0} value={String(v[k])} onChange={set(k)} /></Field>
            ))}
            <Field label="Bag weight kg"><Input type="number" min={0} placeholder={`auto: bags × ${MASS.bag}`} value={v.bag_kg} onChange={set("bag_kg")} /></Field>
            <Field label="Take-off fuel kg"><Input type="number" min={0} value={String(v.fuel_kg)} onChange={set("fuel_kg")} /></Field>
            <Field className="wide" label="NOTOC"><Textarea maxLength={500} resize="vertical" value={notoc} onChange={(_, data) => setNotoc(data.value)} /></Field>
          </div>
        </Card>
        <Card className="card">
          <h3>Result</h3>
          <Meter label="ZFW" value={calc.zfw} max={A321.mzfw} />
          <Meter label="TOW" value={calc.tow} max={A321.mtow} />
          <p className="hint">Passengers {calc.pax_kg} kg · seats {Number(v.adult) + Number(v.child)} / {A321.seats}</p>
          {calc.issues.map((i) => <MessageBar key={i} intent="error"><MessageBarBody>{i}</MessageBarBody></MessageBar>)}
          {live?.status === "signed" && <MessageBar intent="warning"><MessageBarBody>v{live.version} is signed by {live.signed_by}. Sending a new version voids that signature.</MessageBarBody></MessageBar>}
          {err && <ErrorNotice>{err}</ErrorNotice>}
          <Button data-tour="send" appearance="primary" size="large" className="big" icon={<Send20Regular />} disabled={!canSend} onClick={send}>Send to captain's EFB</Button>
        </Card>
      </div>
      <Card className="card">
        <h3>Versions</h3>
        <Table>
          <TableHeader><TableRow><TableHeaderCell>Version</TableHeaderCell><TableHeaderCell>Sent</TableHeaderCell><TableHeaderCell>ZFW</TableHeaderCell><TableHeaderCell>TOW</TableHeaderCell><TableHeaderCell>Status</TableHeaderCell></TableRow></TableHeader>
          <TableBody>
            {history.map((h) => (
              <TableRow key={h.id}><TableCell>v{h.version}</TableCell><TableCell>{hhmm(h.sent_at)}</TableCell><TableCell>{h.zfw}</TableCell><TableCell>{h.tow}</TableCell>
                <TableCell><Badge appearance="tint" color={h.status === "signed" ? "success" : "informative"}>{h.status}</Badge>{h.signed_by ? ` · ${h.signed_by} ${hhmm(h.signed_at!)}` : ""}</TableCell></TableRow>
            ))}
            {history.length === 0 && <TableRow><TableCell colSpan={5} className="hint">No loadsheet sent yet.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </Card>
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
