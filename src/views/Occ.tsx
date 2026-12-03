import { Badge, Card, MessageBar, MessageBarBody, Toolbar, ToolbarButton } from "@fluentui/react-components";
import { ArrowCounterclockwise20Regular, ArrowUpload20Regular } from "@fluentui/react-icons";
import { Table, TableHeader, TableBody, TableRow, TableHeaderCell, TableCell } from "@fluentui/react-components";
import { Input } from "@fluentui/react-components";
import { useEffect, useRef, useState } from "react";
import { simulateTsat, type delayReport, AS_IS_LAG_MIN, DELAY_CODES, MIN, TASKS } from "../logic";
import type { AcdmEntry, MessageRow } from "../../server/db";
import { api } from "../api";
import { ErrorNotice, Kpi, Rail } from "./widgets";
import { errText, hhmm, hhmmOn, type ViewProps } from "./util";

type Section = "schedule" | "acdm" | "msgs" | "delays";

export default function Occ({ flights, refresh }: ViewProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [section, setSection] = useState<Section>("schedule");
  const [msg, setMsg] = useState<{ text: string; intent: "success" | "warning" | "error" } | null>(null);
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
      setMsg({ text: `${r.added} new flight(s) imported, ${r.existing} already existed, ${r.errors.length} line(s) rejected.`, intent: r.errors.length ? "warning" : "success" });
      await refresh();
    } catch (e) { setMsg({ text: errText(e), intent: "error" }); }
  }

  return (
    <div className="occ">
      <Rail id="occ" value={section} onPick={setSection} items={[["schedule", "Schedule"], ["acdm", "A-CDM log"], ["msgs", "IATA messages"], ["delays", "Delay report"]]} />
      <div className="body" id="occ-panel" role="tabpanel" aria-labelledby={`occ-tab-${section}`} tabIndex={0}>
      <div className="kpis">
        <Kpi label="Flights" value={flights.length} />
        <Kpi label="On stand" value={flights.filter((f) => f.on_block != null && f.off_block == null).length} />
        <Kpi label="Departed" value={flights.filter((f) => f.off_block != null).length} />
        <Kpi label="Delayed departures" value={report?.flights ?? 0} tone={report?.flights ? "warn" : "ok"} />
        <Kpi label="Slots lost (TurnSync)" value={lost} tone={lost ? "bad" : "ok"} />
        <Kpi label={`Slots As-Is would lose (+${AS_IS_LAG_MIN} min lag)`} value={lostAsIs} tone={lostAsIs ? "bad" : "ok"} />
      </div>

      {section === "schedule" && <Card className="card">
        <div className="head">
          <h2>Schedule</h2>
          <Toolbar className="toolbar" aria-label="Schedule actions">
            <ToolbarButton icon={<ArrowUpload20Regular />} onClick={() => fileInput.current?.click()}>Import schedule CSV</ToolbarButton>
            <input ref={fileInput} type="file" accept=".csv" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
            <ToolbarButton icon={<ArrowCounterclockwise20Regular />} onClick={async () => { try { await api.resetDemo(); setMsg({ text: "Demo data reloaded.", intent: "success" }); setErrors([]); await refresh(); } catch (error) { setMsg({ text: errText(error), intent: "error" }); } }}>
              Reset demo data
            </ToolbarButton>
          </Toolbar>
        </div>
        {msg && <MessageBar intent={msg.intent}><MessageBarBody>{msg.text}</MessageBarBody></MessageBar>}
        {errors.length > 0 && <ErrorNotice><ul>{errors.map((e) => <li key={e}>{e}</li>)}</ul></ErrorNotice>}
        <div className="scroll">
          <Table>
            <TableHeader><TableRow><TableHeaderCell>Flight</TableHeaderCell><TableHeaderCell>Route</TableHeaderCell><TableHeaderCell>Reg</TableHeaderCell><TableHeaderCell>Stand</TableHeaderCell><TableHeaderCell>STA</TableHeaderCell><TableHeaderCell>ETA (edit)</TableHeaderCell><TableHeaderCell>STD</TableHeaderCell><TableHeaderCell>Pax</TableHeaderCell><TableHeaderCell>Bags</TableHeaderCell></TableRow></TableHeader>
            <TableBody>
              {flights.map((f) => (
                <TableRow key={f.id}>
                  <TableCell><b>{f.flight_no}</b></TableCell><TableCell>{f.route}</TableCell><TableCell>{f.reg}</TableCell>
                  <TableCell><Input aria-label={`Stand for ${f.flight_no}`} defaultValue={f.stand} disabled={f.off_block != null}
                    onBlur={(e) => e.target.value.trim() && e.target.value !== f.stand && api.updateFlight(f.id, f.eta, e.target.value.trim()).then(refresh).catch((x) => setMsg({ text: errText(x), intent: "error" }))} /></TableCell>
                  <TableCell>{hhmm(f.sta)}</TableCell>
                  <TableCell><Input key={f.eta} aria-label={`ETA for ${f.flight_no}`} data-tour="eta" type="time" defaultValue={hhmm(f.eta)} disabled={f.on_block != null}
                    onChange={(e) => e.target.value && api.updateFlight(f.id, hhmmOn(f.sta, e.target.value), f.stand).then(refresh).catch((x) => setMsg({ text: errText(x), intent: "error" }))} /></TableCell>
                  <TableCell>{hhmm(f.std)}</TableCell><TableCell>{f.pax_adult + f.pax_child + f.pax_infant}</TableCell><TableCell>{f.bags}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>}

      <div className="grid2">
        {section === "acdm" && <Card className="card">
          <h2>A-CDM portal log (simulated)</h2>
          <div className="scroll tall">
            <Table>
              <TableHeader><TableRow><TableHeaderCell>Sent</TableHeaderCell><TableHeaderCell>Flight</TableHeaderCell><TableHeaderCell>TOBT</TableHeaderCell><TableHeaderCell>TSAT</TableHeaderCell><TableHeaderCell>Source</TableHeaderCell><TableHeaderCell>Lost</TableHeaderCell><TableHeaderCell>As-Is</TableHeaderCell></TableRow></TableHeader>
              <TableBody>
                {log.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell>{hhmm(e.at)}</TableCell><TableCell>{e.flight_no}</TableCell>
                    <TableCell>{e.old_tobt ? `${hhmm(e.old_tobt)} → ` : ""}{hhmm(e.tobt)}</TableCell><TableCell>{hhmm(e.tsat)}</TableCell>
                    <TableCell>{e.source}</TableCell><TableCell><Badge appearance="tint" color={e.slot_lost ? "danger" : "subtle"}>{e.slot_lost ? "yes" : "no"}</Badge></TableCell>
                    <TableCell><Badge appearance="tint" color={asIsLost(e) ? "danger" : "subtle"}>{asIsLost(e) ? "yes" : "no"}</Badge></TableCell>
                  </TableRow>
                ))}
                {log.length === 0 && <TableRow><TableCell colSpan={7} className="hint">No TOBT sent yet.</TableCell></TableRow>}
              </TableBody>
            </Table>
          </div>
        </Card>}

        {section === "msgs" && <section className="card" aria-label="IATA message outbox">
          <h2>IATA message outbox</h2>
          {outbox.length === 0 ? <p className="hint">No messages yet.</p> : (
            <div className="msgs scroll tall">{outbox.map((m) => <Card key={m.id} appearance="outline"><b>{m.type} · {m.flight_no} · {hhmm(m.created_at)}</b><pre>{m.body}</pre></Card>)}</div>
          )}
        </section>}
      </div>

      {section === "delays" && <Card className="card">
        <h2>Delay report</h2>
        {!report?.flights ? <p className="hint">No delayed departures recorded yet.</p> : (
          <>
            <p className="hint">{report.flights} flight(s), {report.minutes} min</p>
            <div className="reports">
              {([["By IATA code", report.byCode, codeLabel], ["By route", report.byRoute, String], ["By overrunning task", report.byTask, taskLabel]] as const).map(([title, rows, label]) => (
                <Table key={title}>
                  <TableHeader><TableRow><TableHeaderCell>{title}</TableHeaderCell><TableHeaderCell>Flights</TableHeaderCell><TableHeaderCell>Min</TableHeaderCell></TableRow></TableHeader>
                  <TableBody>{rows.map((r) => <TableRow key={r.key}><TableCell>{label(r.key)}</TableCell><TableCell>{r.flights}</TableCell><TableCell>{r.minutes}</TableCell></TableRow>)}</TableBody>
                </Table>
              ))}
            </div>
          </>
        )}
      </Card>}
      </div>
    </div>
  );
}
