import { GanttChart } from "@fluentui/react-charts";
import { Avatar, Badge, Card, CardHeader, MessageBar, MessageBarActions, MessageBarBody } from "@fluentui/react-components";
import { ErrorNotice } from "./widgets";
import { Table, TableHeader, TableBody, TableRow, TableHeaderCell, TableCell } from "@fluentui/react-components";
import { Button, Drawer, DrawerBody, DrawerHeader, DrawerHeaderTitle, Field, Input, Tab as FluentTab, TabList, Textarea, Toolbar, ToolbarButton, Tooltip } from "@fluentui/react-components";
import { useEffect, useRef, useState } from "react";
import { MIN, STAGES, STANDARD_MIN, TASKS, briefingIssues, etaChanges, findConflicts, managedWindows, planReassign, predictTobt, rampEvents, stageOf, taskState, tobtAction, windowAtRisk, type Booking, type Resource, type TurnaroundBriefing } from "../logic";
import type { AuditEntry, Flight } from "../../server/db";
import { api } from "../api";
import { PlaneIcon } from "../icons";
import { ArrowSwap20Regular, Bot20Regular, Checkmark20Regular, Dismiss24Regular, Save20Regular } from "@fluentui/react-icons";
import Split from "./Split";
import AgentAssistant from "./AgentAssistant";
import { buildGanttData } from "./ganttData";
import { defaultBriefing, errText, fno, hhmm, title, type ViewProps } from "./util";

type Tab = "summary" | "tasks" | "docs" | "briefing";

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
  const data = buildGanttData(f, now);
  const earliest = Math.min(...data.map((point) => (point.x.start as Date).getTime()));
  const latest = Math.max(...data.map((point) => (point.x.end as Date).getTime()));
  return (
    <Card className="card">
      <div className="split2"><h3 data-agent-task-heading>Task progress · {f.on_block != null ? `T+${Math.floor((now - f.on_block) / MIN)} min` : "not on-block"}</h3><small>Current time {hhmm(now)}</small></div>
      <GanttChart chartTitle="Turnaround task progress" useUTC={false} data={data} height={Math.max(240, data.length * 30 + 100)} barHeight={16}
        annotations={now >= earliest && now <= latest ? [{ text: `Now ${hhmm(now)}`, coordinates: { type: "mixed", xCoordinateType: "data", x: new Date(now), yCoordinateType: "relative", y: 0 } }] : []} />
    </Card>
  );
}

function Detail({ f, now, refresh, res, book, openAgent, briefing, onBriefingChange, onSaveBriefing, savedBriefing }: { f: Flight; now: number; refresh: () => Promise<void>; res: Resource[]; book: Booking[]; openAgent: () => void; briefing: TurnaroundBriefing; onBriefingChange: (value: TurnaroundBriefing) => void; onSaveBriefing: () => void; savedBriefing?: TurnaroundBriefing } ) {
  const [tab, setTab] = useState<Tab>("summary");
  const [events, setEvents] = useState<AuditEntry[]>([]);
  const [err, setErr] = useState("");
  useEffect(() => { api.timeline(f.id).then(setEvents).catch(() => {}); }, [f.id, f.eta, f.tobt, f.on_block, f.off_block, f.loadsheet?.version, f.loadsheet?.status, JSON.stringify(f.milestones)]);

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
      <Toolbar className="toolbar2" aria-label="Turnaround actions">
        <ToolbarButton icon={<Checkmark20Regular />} data-tour="confirm" disabled={!needs} onClick={() => fix(api.confirmTobt(f.id))}>Confirm TOBT{needs ? ` ${hhmm(p)}` : ""}</ToolbarButton>
        <ToolbarButton icon={<Bot20Regular />} onClick={openAgent}>TurnSync Agent</ToolbarButton>
        <span className="spacer" />
        <Badge appearance="tint" color="informative">A-CDM simulated</Badge>
        <b className="clock">{new Date(now).toTimeString().slice(0, 8)}</b>
      </Toolbar>
      {err && <ErrorNotice>{err}</ErrorNotice>}
      <Card className="card">
        <CardHeader image={<Avatar size={40} color="brand" icon={<PlaneIcon />} aria-hidden="true" />}
          header={<h2>{title(f)}</h2>} description={`Turnaround · ${f.ac_type} · Stand ${f.stand}`} />
          <dl className="times" data-agent-times>
            <div><dd>{f.on_block ? hhmm(f.on_block) : "—"}</dd><dt>On-block</dt></div>
            <div><dd>{hhmm(f.std)}</dd><dt>STD</dt></div>
            <div><dd>{hhmm(p)}</dd><dt>Predicted TOBT</dt></div>
            <div><dd>{f.tobt ? hhmm(f.tobt) : "—"}</dd><dt>TOBT at A-CDM</dt></div>
          </dl>
        <div className="stage-summary">
          <b>Turnaround process</b><small>{f.on_block ? `Active for ${Math.floor((now - f.on_block) / MIN)} min` : "Not on-block yet"}</small>
          <div className="stage-badges" aria-label="Turnaround stages">{STAGES.map((name, i) => <Badge key={name} appearance="tint" color={i < stage ? "success" : i === stage ? "informative" : "subtle"}>{name} · {i < stage ? "Complete" : i === stage ? "Current" : "Upcoming"}</Badge>)}</div>
        </div>
        <TabList aria-label="Turnaround details" className="tabs2" selectedValue={tab} onTabSelect={(_, data) => setTab(data.value as Tab)}>
          {([["summary", "Summary"], ["tasks", "Tasks & GSE"], ["docs", "Documents"], ["briefing", "Briefing"]] as [Tab, string][]).map(([k, l]) =>
            <FluentTab key={k} value={k} id={`control-tab-${k}`} aria-controls="control-panel">{l}</FluentTab>)}
        </TabList>
      </Card>

      <div id="control-panel" role="tabpanel" aria-labelledby={`control-tab-${tab}`} tabIndex={0}>
      {tab === "summary" && (
        <>
          <div className="two">
            <Card className="card">
              <h3>TURNAROUND</h3>
              <dl className="kv">
                <dt>Flight</dt><dd>{title(f)}</dd>
                <dt>Aircraft</dt><dd>{f.ac_type} · {f.reg}</dd>
                <dt>Stand</dt><dd>{f.stand}</dd>
                <dt>Inbound</dt><dd>{f.on_block ? `on-block ${hhmm(f.on_block)}` : `STA ${hhmm(f.sta)} · ETA ${hhmm(f.eta)}`}</dd>
                <dt>Fuel truck</dt><dd>{mine.find((r) => r.type === "Fuel truck")?.name ?? "—"}</dd>
                <dt>Loadsheet</dt><dd>{ls ? `v${ls.version} ${ls.status}` : "none yet"}</dd>
              </dl>
            </Card>
            <div className="stack">
              <Card className="card">
                <div className="split2"><h3>Up next</h3><small>{alerts.length ? `${alerts.length} open action(s)` : "no open actions"}</small></div>
                <MessageBar intent="info"><MessageBarBody>{next.label} · plan {hhmm(next.plan)}</MessageBarBody></MessageBar>
                {alerts.length ? alerts.map((a) => <MessageBar key={a} intent="warning"><MessageBarBody>{a}</MessageBarBody></MessageBar>)
                  : <p><b>No action needed</b><small>System is sending updates automatically</small>TOBT updates within 5 minutes go to A-CDM without manual re-keying.</p>}
              </Card>
              <Card className="card">
                <div className="split2"><h3>Timeline</h3><small>newest first</small></div>
                <ul className="tl">
                  {events.map((e) => (
                    <li key={e.id}><Avatar name={e.actor} size={28} aria-hidden="true" /><span><b>{e.actor}</b><small>{e.detail}</small></span><small>{hhmm(e.at)}</small></li>
                  ))}
                </ul>
                {events.length === 0 && <p className="hint">Nothing recorded yet.</p>}
              </Card>
            </div>
          </div>
          <Card className="card">
            <h3>TOBT prediction</h3>
            <div className="ring-row">
              <Badge appearance="tint" size="extra-large" color={d <= 0 ? "success" : d <= 5 ? "warning" : "danger"}>{d > 0 ? `+${d}` : d} min</Badge>
              <div><b>{d <= 0 ? "On time" : `${d} min late`}</b><small>vs STD {hhmm(f.std)} · min</small><small>{f.tsat ? `TSAT ${hhmm(f.tsat)}` : "TSAT not yet issued"}</small></div>
            </div>
            <p className="hint">▲ {worst}</p>
            <small className="hint">Predicted from live ramp milestones. Changes up to 5 min go to A-CDM automatically.</small>
          </Card>
          <Card className="card">
            <h3>Documents</h3>
            <dl className="kv wide">
              <dt>eLoadsheet</dt><dd>{!ls ? "Waiting for final figures" : ls.status === "signed" ? `v${ls.version} signed by ${ls.signed_by}` : `v${ls.version} sent, awaiting captain`}</dd>
              <dt>NOTOC</dt><dd>{ls ? ls.notoc : "—"}</dd>
            </dl>
          </Card>
          <Gantt f={f} now={now} />
        </>
      )}
      {tab === "tasks" && (
        <>
          <Gantt f={f} now={now} />
          <Card className="card">
            <h3>Staff &amp; GSE assigned ({mine.length})</h3>
            <Table><TableHeader><TableRow><TableHeaderCell>Kind</TableHeaderCell><TableHeaderCell>Type</TableHeaderCell><TableHeaderCell>Name</TableHeaderCell></TableRow></TableHeader>
              <TableBody>{mine.map((r) => <TableRow key={r.id}><TableCell>{r.kind}</TableCell><TableCell>{r.type}</TableCell><TableCell>{r.name}</TableCell></TableRow>)}
                {mine.length === 0 && <TableRow><TableCell colSpan={3} className="hint">Allocated once the flight is within 90 minutes of STD.</TableCell></TableRow>}</TableBody></Table>
          </Card>
        </>
      )}
      {tab === "docs" && <Docs f={f} />}
      {tab === "briefing" && <Card className="card">
        <div className="split2"><h3>Turnaround briefing</h3><Badge appearance="tint" color="informative">Local draft</Badge></div>
        <form data-agent-briefing-form onSubmit={(event) => { event.preventDefault(); if (!briefingIssues(briefing).length) onSaveBriefing(); }}>
          <div className="form">
            <Field label="Coordinator" required><Input data-agent-field="coordinator" maxLength={80} value={briefing.coordinator} onChange={(_, data) => onBriefingChange({ ...briefing, coordinator: data.value })} /></Field>
            <Field label="Stand" required><Input data-agent-field="stand" maxLength={12} value={briefing.stand} onChange={(_, data) => onBriefingChange({ ...briefing, stand: data.value })} /></Field>
            <Field label="Briefing date" required><Input data-agent-field="date" type="date" value={briefing.date} onChange={(_, data) => onBriefingChange({ ...briefing, date: data.value })} /></Field>
            <Field label="Briefing time (local)" required><Input data-agent-field="time" type="time" value={briefing.time} onChange={(_, data) => onBriefingChange({ ...briefing, time: data.value })} /></Field>
            <Field label="Briefing notes" className="wide"><Textarea data-agent-field="note" maxLength={500} resize="vertical" value={briefing.note} onChange={(_, data) => onBriefingChange({ ...briefing, note: data.value })} /></Field>
          </div>
          <Button data-agent-save-briefing type="submit" appearance="primary" icon={<Save20Regular />} disabled={briefingIssues(briefing).length > 0}>Save local draft</Button>
        </form>
        {savedBriefing && JSON.stringify(savedBriefing) === JSON.stringify(briefing) && <MessageBar intent="success"><MessageBarBody>Briefing draft saved in this session. No operational data was changed.</MessageBarBody></MessageBar>}
      </Card>}
      </div>
    </>
  );
}

function Docs({ f }: { f: Flight }) {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof api.listLoadsheets>>>([]);
  useEffect(() => { api.listLoadsheets(f.id).then(setRows).catch(() => {}); }, [f.id, f.loadsheet?.version, f.loadsheet?.status]);
  return (
    <Card className="card">
      <h3 data-agent-doc-heading>eLoadsheet versions</h3>
      <Table><TableHeader><TableRow><TableHeaderCell>Version</TableHeaderCell><TableHeaderCell>Sent</TableHeaderCell><TableHeaderCell>ZFW</TableHeaderCell><TableHeaderCell>TOW</TableHeaderCell><TableHeaderCell>Status</TableHeaderCell><TableHeaderCell>NOTOC</TableHeaderCell></TableRow></TableHeader>
        <TableBody>{rows.map((h) => <TableRow key={h.id}><TableCell>v{h.version}</TableCell><TableCell>{hhmm(h.sent_at)}</TableCell><TableCell>{h.zfw}</TableCell><TableCell>{h.tow}</TableCell>
          <TableCell><Badge appearance="tint" color={h.status === "signed" ? "success" : "informative"}>{h.status}</Badge>{h.signed_by ? ` · ${h.signed_by} ${hhmm(h.signed_at!)}` : ""}</TableCell><TableCell>{h.notoc}</TableCell></TableRow>)}
          {rows.length === 0 && <TableRow><TableCell colSpan={6} className="hint">No loadsheet sent yet.</TableCell></TableRow>}</TableBody></Table>
    </Card>
  );
}

export default function Control({ flights, now, refresh }: ViewProps) {
  const [id, setId] = useState<number | null>(null);
  const [agentOpen, setAgentOpen] = useState(false);
  const [agentRunning, setAgentRunning] = useState(false);
  const [search, setSearch] = useState("");
  const [briefingDrafts, setBriefingDrafts] = useState<Record<number, TurnaroundBriefing>>({});
  const [savedBriefings, setSavedBriefings] = useState<Record<number, TurnaroundBriefing>>({});
  const previousFlights = useRef<Flight[] | null>(null);
  const [etaNotices, setEtaNotices] = useState<ReturnType<typeof etaChanges>>([]);
  useEffect(() => {
    const changes = etaChanges(previousFlights.current, flights);
    previousFlights.current = flights;
    setEtaNotices((current) => [...changes, ...current.filter((notice) => !changes.some((change) => change.flightId === notice.flightId))]
      .filter((notice) => flights.some((flight) => flight.id === notice.flightId && flight.off_block == null)).slice(0, 5));
  }, [flights]);
  const [compact, setCompact] = useState(() => window.matchMedia("(max-width: 1200px)").matches);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 1200px)");
    const update = () => setCompact(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const [res, setRes] = useState<Resource[]>([]);
  const [book, setBook] = useState<Booking[]>([]);
  const [msg, setMsg] = useState("");
  useEffect(() => { api.resources().then((r) => { setRes(r.resources); setBook(r.bookings); }).catch(() => {}); }, [flights]);
  const active = flights.filter((f) => f.off_block == null);
  const f = active.find((x) => x.id === id) ?? null;
  const briefing = f ? briefingDrafts[f.id] ?? defaultBriefing(f) : null;
  const updateBriefing = (value: TurnaroundBriefing) => { if (f) setBriefingDrafts((current) => ({ ...current, [f.id]: value })); };
  const saveBriefing = () => { if (f && briefing && !briefingIssues(briefing).length) setSavedBriefings((current) => ({ ...current, [f.id]: { ...briefing } })); };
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
      {etaNotices.map((notice) => <MessageBar key={notice.flightId} intent="warning">
        <MessageBarBody><b>{fno({ flight_no: notice.flightNo })}: ETA updated</b> {hhmm(notice.previous)} → {hhmm(notice.current)}. Review turnaround timing and TOBT.</MessageBarBody>
        <MessageBarActions>
          <Button icon={<Bot20Regular />} onClick={() => { setSearch(""); setId(notice.flightId); setAgentOpen(true); }}>Review with Agent</Button>
          <Tooltip content="Dismiss ETA update" relationship="label"><Button appearance="subtle" icon={<Dismiss24Regular />} aria-label={`Dismiss ETA update for ${notice.flightNo}`} onClick={() => setEtaNotices((current) => current.filter((item) => item.flightId !== notice.flightId))} /></Tooltip>
        </MessageBarActions>
      </MessageBar>)}
      {(conflicts.length > 0 || msg) && (
        <MessageBar intent="warning">
          <MessageBarBody>
            {[...new Set(conflicts.map((c) => `${no(c.flight_id)} clashes with ${no(c.other_flight_id)}`))].map((k) => <p key={k}>{k}</p>)}
            {plan.unresolved.length > 0 && <p>{plan.unresolved.length} clash(es) have no free resource of the same type.</p>}
            {msg && <small>{msg}</small>}
          </MessageBarBody>
          <MessageBarActions><Button appearance="primary" icon={<ArrowSwap20Regular />} disabled={!plan.moves.length} onClick={reassign}>Re-assign GSE ({plan.moves.length})</Button></MessageBarActions>
        </MessageBar>
      )}
      <div className="control-workspace"><Split
        title="My turnarounds" items={active} id={f?.id ?? null} onPick={setId} now={now} groups={["At risk", "On track"]} search={search} onSearchChange={setSearch}
        card={(x) => {
          const r = risks(x, now), d = delta(x, now), n = rampEvents(x, now).next;
          return { group: r.length ? "At risk" : "On track", sub: r[0] ?? (x.on_block ? `TOBT ${x.tobt ? hhmm(x.tobt) : "—"}` : `ETA ${hhmm(x.eta)}`),
            pill: { text: d > 0 ? `+${d}` : String(d), tone: d > 5 ? "bad" : d > 0 ? "warn" : "ok" }, chip: { text: n.label, time: n.plan } };
        }}
      >
        {f && briefing && <Detail key={f.id} f={f} now={now} refresh={refresh} res={res} book={book} openAgent={() => setAgentOpen(true)} briefing={briefing} onBriefingChange={updateBriefing} onSaveBriefing={saveBriefing} savedBriefing={savedBriefings[f.id]} />}
      </Split>
      <Drawer className={`agent-drawer${agentRunning ? " agent-running" : ""}`} type={compact ? "overlay" : "inline"} modalType="non-modal" position="end" open={agentOpen} onOpenChange={(_, data) => setAgentOpen(data.open)}>
        <DrawerHeader><DrawerHeaderTitle action={<Tooltip content="Close assistant" relationship="label"><Button appearance="subtle" icon={<Dismiss24Regular />} aria-label="Close assistant" onClick={() => setAgentOpen(false)} /></Tooltip>}>TurnSync Agent</DrawerHeaderTitle></DrawerHeader>
        <DrawerBody>{f && briefing ? <AgentAssistant flight={f} flights={active} now={now} refresh={refresh} active={agentOpen} setSearch={setSearch} briefing={briefing} onBriefingChange={updateBriefing} onRunningChange={setAgentRunning} /> : <p>Select a flight to get started.</p>}</DrawerBody>
      </Drawer></div>
    </>
  );
}
