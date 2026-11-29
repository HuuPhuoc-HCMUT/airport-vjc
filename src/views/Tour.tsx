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

// Blue pulsing frame plus a "Tap …" bubble on the thing to press, scrolled into view once per target.
// The poll re-renders the screen every second, so this runs after every render; scrolling only moves the bubble.
function useHighlight(targets: [string, string][], tip: React.RefObject<HTMLDivElement | null>) {
  const last = useRef<Element | null>(null);
  useEffect(() => {
    const hit = targets.map(([w, label]) => [document.querySelector(`[data-tour~="${w}"]`), label] as const).find(([el]) => el);
    const el = hit?.[0] ?? null;
    document.querySelectorAll(".tour-hl").forEach((x) => x !== el && x.classList.remove("tour-hl"));
    el?.classList.add("tour-hl");
    if (el && el !== last.current) el.scrollIntoView({ block: "center", behavior: "smooth" });
    last.current = el;
    const t = tip.current;
    const place = () => {
      if (!t) return;
      if (!el) { t.style.display = "none"; return; }
      t.textContent = hit![1];
      t.style.display = "block";
      const r = el.getBoundingClientRect();
      const above = r.top > t.offsetHeight + 60; // keep clear of the top bar
      t.classList.toggle("below", !above);
      t.style.top = `${above ? r.top - t.offsetHeight - 12 : r.bottom + 12}px`;
      t.style.left = `${Math.max(8, Math.min(innerWidth - t.offsetWidth - 8, r.left + r.width / 2 - t.offsetWidth / 2))}px`;
    };
    place();
    addEventListener("scroll", place, true);
    addEventListener("resize", place);
    return () => { removeEventListener("scroll", place, true); removeEventListener("resize", place); };
  });
  useEffect(() => () => { document.querySelectorAll(".tour-hl").forEach((x) => x.classList.remove("tour-hl")); }, []);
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
  const tip = useRef<HTMLDivElement>(null);
  // Wrong team for this step: point at the switch button, not at the other team's screen.
  const wrongRole = !done && flight != null && user.role !== TOUR[step].role;
  useHighlight(done || !flight ? [] : wrongRole ? [["switch", "Tap to switch team"]] : text.target, tip);
  if (!flight) return null; // the flight arrives with the first poll

  const go = (p: Promise<unknown>) => p.then(() => setErr(""), (e) => setErr(errText(e)));
  const role = (r: Role) => go(api.switchRole(r).then(onUser));
  const need = done ? null : TOUR[step].role;

  return (
    <>
    <div ref={tip} className="tourtip" aria-hidden="true" />
    <aside className={`tour ${open ? "" : "shut"}`} aria-label="Playground guide">
      <button className="tourhead" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span><b>{fno(flight)}</b> · {done ? "Complete" : `Step ${step + 1} of ${TOUR.length}`}</span>
        <span className="dots" aria-hidden="true">{TOUR.map((s, i) => <i key={i} className={s.done(flight) ? "on" : i === step ? "cur" : ""} />)}</span>
        <span>{open ? "⌄" : "⌃"}</span>
      </button>
      {open && (
        <div className="tourbody">
          {done ? (
            <>
              <h3>Turnaround complete in {Math.round((flight.off_block! - (flight.sta - 5 * MIN)) / MIN)} min</h3>
              <p>The as-is process needed paper forms, radio calls and 5–10 min of TOBT lag. Here every team worked on one shared record.</p>
              <button className="primary" onClick={() => go(onNew())}>New tour</button>
            </>
          ) : (
            <>
              <small className="who">{need}</small>
              <h3>{step + 1}. {text.title}</h3>
              <ol>{text.steps(flight, now).map((s, i) => <li key={i}>{s}</li>)}</ol>
              {step === 0 && user.role === "OCC" && (
                <button className="primary" onClick={() => go(api.updateFlight(flight.id, flight.sta + TOUR_LATE_MIN * MIN, flight.stand).then(refresh))}>
                  Set ETA +{TOUR_LATE_MIN} min
                </button>
              )}
              <p className="why"><b>Why it matters:</b> {text.why}</p>
              {user.role !== need && <button data-tour="switch" className="primary" onClick={() => role(need!)}>Switch to {need}</button>}
            </>
          )}
          {err && <p className="alert">{err}</p>}
          <details>
            <summary>All steps</summary>
            <ul className="steps">{TOUR.map((s, i) => <li key={i} className={s.done(flight) ? "done" : ""}>{s.done(flight) ? "✓" : i + 1} · {s.role} · {TEXT[i].title}</li>)}</ul>
            <label>Explore as…
              <select value={user.role ?? ""} onChange={(e) => role(e.target.value as Role)}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select>
            </label>
          </details>
        </div>
      )}
    </aside>
    </>
  );
}
