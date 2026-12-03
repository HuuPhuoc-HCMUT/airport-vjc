import { Avatar, Badge, Card, CardHeader, MessageBar, MessageBarBody, Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow } from "@fluentui/react-components";
import { ErrorNotice } from "./widgets";
import { Button, Field, Select, Spinner, Tooltip } from "@fluentui/react-components";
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
      tools={<Tooltip content="Sync now" relationship="label"><Button appearance="subtle" icon={syncing ? <Spinner size="tiny" /> : <RefreshIcon />} disabled={syncing} onClick={sync} aria-label="Sync now" /></Tooltip>}
    >
      {f && ev && (
        <div className="ramp">
          <Card className="card">
            <CardHeader image={<Avatar size={40} color="brand" icon={<PlaneIcon />} aria-hidden="true" />}
              header={<h2>{fno(f)} · {arrow(f.route)}</h2>}
              description={`Stand ${f.stand} · ${f.ac_type} · ${f.reg}`}
              action={<div className="tobt"><b>{f.tobt ? hhmm(f.tobt) : "—"}</b><small>TOBT</small></div>} />
          </Card>
          <Card className="card">
            <div className="split2"><h3>Next milestone</h3><small>plan {hhmm(ev.next.plan)}</small></div>
            {pending ? (
              <div className="delaybox">
                <MessageBar intent="warning"><MessageBarBody>Off-block {Math.round((pending.at - f.std) / MIN)} min after STD. Select the delay code.</MessageBarBody></MessageBar>
                <Field label="Delay code"><Select value={pending.code} onChange={(e) => setPending({ ...pending, code: e.target.value })}>
                  {DELAY_CODES.map((c) => <option key={c.code} value={c.code}>{c.code} · {c.label}</option>)}
                </Select></Field>
                <Button appearance="primary" size="large" className="big" onClick={() => act(api.recordDeparture(f.id, pending.code)).then(() => { setPending(null); setId(null); })}>Confirm off-block</Button>
                <Button onClick={() => setPending(null)}>Cancel</Button>
              </div>
            ) : (
              <Button data-tour={`next ${ev.next.key}`} appearance="primary" size="large" className="big" onClick={() => record(ev.next)}>{ev.next.label}</Button>
            )}
            <small className="hint">One tap, time-stamped to dashboard, OCC, A-CDM</small>
          </Card>
          {err && <ErrorNotice>{err}</ErrorNotice>}
          {lateTasks.slice(0, 2).map((t) => (
            <MessageBar key={t.key} intent="warning"><MessageBarBody><b>{t.label} past plan</b> · planned end {hhmm(f.on_block! + t.end * MIN)}</MessageBarBody></MessageBar>
          ))}
          <h3>Turnaround checklist</h3>
          <div className="scroll"><Table aria-label="Turnaround checklist" size="small">
            <TableHeader><TableRow><TableHeaderCell>Milestone</TableHeaderCell><TableHeaderCell>Time</TableHeaderCell><TableHeaderCell>Status</TableHeaderCell></TableRow></TableHeader>
            <TableBody>
              {ev.events.map((e) => {
                const isNext = e.key === ev.next.key;
                const can = e.at == null && (f.on_block != null || e.kind === "on_block");
                return (
                  <TableRow key={e.key}>
                    <TableCell>{e.label}</TableCell>
                    <TableCell>{hhmm(e.at ?? e.plan)}</TableCell>
                    <TableCell>{e.at != null ? <Badge color="success" appearance="tint">Synced</Badge>
                      : isNext ? <Badge color="informative" appearance="tint">Next</Badge>
                      : can ? <Button data-tour={e.key} appearance="outline" size="small" onClick={() => record(e)}>Record</Button>
                      : <Badge color={e.late ? "danger" : "subtle"} appearance="tint">{e.late ? "Late" : "Planned"}</Badge>}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table></div>
        </div>
      )}
    </Split>
  );
}
