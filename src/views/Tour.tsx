import { ErrorNotice } from "./widgets";
import { Accordion, AccordionItem, AccordionHeader, AccordionPanel, Badge, Button, Card, Field, Popover, PopoverSurface, ProgressBar, Select } from "@fluentui/react-components";
import { Checkmark20Regular } from "@fluentui/react-icons";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "../api";
import type { Flight } from "../../server/db";
import type { SessionUser } from "../../server/session";
import { MIN, ROLES, TOUR, TOUR_LATE_MIN, predictTobt, tourStep, type Role } from "../logic";
import { errText, fno, hhmm } from "./util";

type Text = {
  title: string;
  steps: (f: Flight, now: number) => ReactNode[];
  why: string;
  target: [string, string][]; // [data-tour word, short label] to point at, first one found on screen wins
};

// What the card says at each step; the role and the "done" rule live in TOUR (logic.ts). Button labels match the screens.
const TEXT: Text[] = [
  {
    title: "The inbound flight is late",
    steps: (f) => [
      <>You are on <b>Schedule</b>. Your flight <b>{fno(f)}</b> is the only row.</>,
      <>In <b>ETA (edit)</b>, change <b>{hhmm(f.sta)} → {hhmm(f.sta + TOUR_LATE_MIN * MIN)}</b>. It saves as soon as you change it.</>,
      <>Typing a time is fiddly on a phone, so you can tap <b>Set ETA +{TOUR_LATE_MIN} min</b> below instead.</>,
    ],
    why: "TurnSync re-predicts the departure time (TOBT) at once and warns Turnaround Control.",
    target: [["eta", "Change the ETA here"]],
  },
  {
    title: "Approve the new TOBT",
    steps: (f, now) => [
      <>In <b>My turnarounds</b>, open <b>At risk</b> and tap <b>{fno(f)}</b>.</>,
      <>Look at <b>TOBT prediction</b>: it is about {Math.round((predictTobt(f, now) - f.std) / MIN)} min later than STD.</>,
      <>Tap <b>✓ Confirm TOBT {hhmm(predictTobt(f, now))}</b> at the top.</>,
    ],
    why: "Changes over 5 min wait for a person. Small ones go to the airport A-CDM portal by themselves.",
    target: [["confirm", "Tap Confirm TOBT"], ["flight", "Tap your flight"]],
  },
  {
    title: "The aircraft is on stand",
    steps: (f) => [
      <>Tap <b>{fno(f)}</b> in <b>Turnarounds</b>.</>,
      <>Under <b>Next milestone</b>, tap the big blue <b>On-block</b> button.</>,
    ],
    why: "The time comes from the server clock, so every screen agrees.",
    target: [["on_block", "Tap On-block"], ["flight", "Tap your flight"]],
  },
  {
    title: "Service the aircraft",
    steps: () => [
      <>Fastest: in <b>Turnaround checklist</b>, tap <b>Record</b> next to <b>Deboarding finished</b>.</>,
      <>Or keep tapping <b>Next milestone</b> (Chocks &amp; GPU started, Deboarding started…) up to that point.</>,
    ],
    why: "Turnaround Control's Gantt chart and TOBT move with every tap.",
    target: [["deboarding:finish", "Tap Record here"], ["next", "Tap Next milestone"], ["flight", "Tap your flight"]],
  },
  {
    title: "Prepare the loadsheet",
    steps: (f) => [
      <>Tap <b>{fno(f)}</b> in <b>Loadsheets</b>.</>,
      <><b>Figures</b> are pre-filled from booking (Adults {f.pax_adult}, Children {f.pax_child}, Infants {f.pax_infant}, Bags {f.bags}, fuel 10000 kg, NOTOC “No dangerous goods”). You do not need to type anything.</>,
      <>Try it: set <b>Take-off fuel kg</b> to <b>30000</b>. <b>Result</b> shows a red limit error and Send is locked. Put <b>10000</b> back.</>,
      <>Tap <b>Send to captain's EFB</b>.</>,
    ],
    why: "The server re-checks the weights against aircraft limits before accepting.",
    target: [["send", "Tap Send"], ["flight", "Tap your flight"]],
  },
  {
    title: "Accept the loadsheet",
    steps: (f) => [
      <>Tap <b>{fno(f)}</b> in <b>Documents</b>.</>,
      <>Check the table: every line is within its limit, and NOTOC shows <b>No DG</b>.</>,
      <>Tap <b>Accept &amp; sign edition {f.loadsheet?.version ?? 1}</b>. Your name and <b>valid</b> appear.</>,
    ],
    why: "The signature covers the exact figures. If Load Control sends a new edition, the old signature is void.",
    target: [["sign", "Tap Accept & sign"], ["flight", "Tap your flight"]],
  },
  {
    title: "Push back",
    steps: (f) => [
      <>Open <b>{fno(f)}</b>.</>,
      <>In <b>Turnaround checklist</b>, tap <b>Record</b> next to <b>Off-block</b> (or the red <b>Off-block</b> button when it is the next milestone).</>,
      <>If more than 15 min have passed since STD, choose a delay code, then tap <b>Confirm off-block</b>.</>,
    ],
    why: "TurnSync sends the IATA departure messages. See them under OCC → IATA messages.",
    target: [["off_block", "Tap Off-block"], ["flight", "Tap your flight"]],
  },
];

// Highlight the current action and anchor a Fluent popover to it.
function useHighlight(targets: [string, string][]) {
  const last = useRef<Element | null>(null);
  const [target, setTarget] = useState<{ element: HTMLElement; label: string } | null>(null);
  useEffect(() => {
    const hit = targets.map(([word, label]) => [document.querySelector<HTMLElement>(`[data-tour~="${word}"]`), label] as const).find(([element]) => element);
    const element = hit?.[0] ?? null;
    document.querySelectorAll(".tour-hl").forEach((item) => item !== element && item.classList.remove("tour-hl"));
    element?.classList.add("tour-hl");
    if (element && element !== last.current) element.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    last.current = element;
    setTarget((previous) => previous?.element === element && previous?.label === hit?.[1] ? previous : element ? { element, label: hit![1] } : null);
  });
  useEffect(() => () => { document.querySelectorAll(".tour-hl").forEach((item) => item.classList.remove("tour-hl")); }, []);
  return target;
}

export default function Tour({ user, flight, now, refresh, onUser, onNew }: {
  user: SessionUser; flight: Flight | null; now: number; refresh: () => Promise<void>;
  onUser: (u: SessionUser) => void; onNew: () => Promise<void>;
}) {
  const [open, setOpen] = useState(true);
  const [err, setErr] = useState("");
  const step = flight ? tourStep(flight) : 0;
  const done = flight != null && step < 0;
  const text = TEXT[Math.max(step, 0)];
  // Wrong team for this step: point at the switch button, not at the other team's screen.
  const wrongRole = !done && flight != null && user.role !== TOUR[step].role;
  const target = useHighlight(done || !flight ? [] : wrongRole ? [["switch", "Tap to switch team"]] : text.target);
  if (!flight) return null; // the flight arrives with the first poll

  const go = (p: Promise<unknown>) => p.then(() => setErr(""), (e) => setErr(errText(e)));
  const role = (r: Role) => go(api.switchRole(r).then(onUser));
  const need = done ? null : TOUR[step].role;

  return (
    <>
    {target && <Popover open withArrow appearance="brand" unstable_disableAutoFocus positioning={{ target: target.element, position: "above", align: "center", offset: 12 }}><PopoverSurface aria-hidden="true" style={{ pointerEvents: "none" }}>{target.label}</PopoverSurface></Popover>}
    <Card className={`tour ${open ? "" : "shut"}`} role="complementary" aria-label="Playground guide">
      <Accordion className="tour-guide" collapsible openItems={open ? ["guide"] : []} onToggle={(_, data) => setOpen(data.openItems.includes("guide"))}><AccordionItem value="guide">
      <AccordionHeader className="tourhead">
        <span><b>{fno(flight)}</b> · {done ? "Complete" : `Step ${step + 1} of ${TOUR.length}`}</span>
        <ProgressBar aria-label="Tour progress" value={done ? 1 : step / TOUR.length} />
      </AccordionHeader>
      {open && (
        <AccordionPanel className="tourbody">
          {done ? (
            <>
              <h3>Turnaround complete in {Math.round((flight.off_block! - (flight.sta - 5 * MIN)) / MIN)} min</h3>
              <p>The as-is process needed paper forms, radio calls and 5–10 min of TOBT lag. Here every team worked on one shared record.</p>
              <Button appearance="primary" className="primary" onClick={() => go(onNew())}>New tour</Button>
            </>
          ) : (
            <>
              <small className="who">{need}</small>
              <h3>{step + 1}. {text.title}</h3>
              <ol>{text.steps(flight, now).map((s, i) => <li key={i}>{s}</li>)}</ol>
              {step === 0 && user.role === "OCC" && (
                <Button appearance="primary" className="primary" onClick={() => go(api.updateFlight(flight.id, flight.sta + TOUR_LATE_MIN * MIN, flight.stand).then(refresh))}>
                  Set ETA +{TOUR_LATE_MIN} min
                </Button>
              )}
              <p className="why"><b>Why it matters:</b> {text.why}</p>
              {user.role !== need && <Button data-tour="switch" appearance="primary" className="primary" onClick={() => role(need!)}>Switch to {need}</Button>}
            </>
          )}
          {err && <ErrorNotice>{err}</ErrorNotice>}
          <Accordion collapsible><AccordionItem value="steps">
            <AccordionHeader>All steps</AccordionHeader><AccordionPanel>
            <ul className="steps">{TOUR.map((s, i) => <li key={i}><Badge appearance="tint" color={s.done(flight) ? "success" : "subtle"} icon={s.done(flight) ? <Checkmark20Regular /> : undefined}>{s.done(flight) ? "Done" : i + 1}</Badge> {s.role} · {TEXT[i].title}</li>)}</ul>
            <Field label="Explore as…">
              <Select value={user.role ?? ""} onChange={(e) => role(e.target.value as Role)}>{ROLES.map((r) => <option key={r}>{r}</option>)}</Select>
            </Field>
          </AccordionPanel></AccordionItem></Accordion>
        </AccordionPanel>
      )}
      </AccordionItem></Accordion>
    </Card>
    </>
  );
}
