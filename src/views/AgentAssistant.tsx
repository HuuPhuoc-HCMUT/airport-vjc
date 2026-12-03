import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Accordion, AccordionHeader, AccordionItem, AccordionPanel, Badge, Button, Card, Input, MessageBar, MessageBarBody } from "@fluentui/react-components";
import { Bot20Regular, Cursor32Filled, Send20Regular } from "@fluentui/react-icons";
import type { Flight } from "../../server/db";
import { TASKS, predictTobt, rampEvents, taskState, tobtAction, windowAtRisk } from "../logic";
import { api } from "../api";
import { errText, fno, hhmm } from "./util";
import { matchFlights, mentionedFlight, verticalScrollOffset } from "./agentMotion";

type Message = { id: number; author: "user" | "agent"; text: string; proposal?: { flightId: number; previous: number; predicted: number } };
const examples = ["Review flight end to end", "Check delay risk", "Summarize progress", "Check TOBT"];
const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").toLowerCase();

type Visual = { label: string; x: number; y: number; left: number; top: number; width: number; height: number; clicking: boolean; target: HTMLElement };
const wait = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal.aborted) { reject(new DOMException("Stopped", "AbortError")); return; }
  const timer = window.setTimeout(() => { signal.removeEventListener("abort", abort); resolve(); }, ms);
  const abort = () => { window.clearTimeout(timer); reject(new DOMException("Stopped", "AbortError")); };
  signal.addEventListener("abort", abort, { once: true });
});

// Wait for smooth document scrolling to settle before pointing or clicking.
async function reveal(target: HTMLElement, signal: AbortSignal, reduced: boolean) {
  const rect = target.getBoundingClientRect();
  const offset = verticalScrollOffset(rect.top, rect.bottom, window.innerHeight);
  if (Math.abs(offset) < 1) return;
  window.scrollBy({ top: offset, behavior: reduced ? "instant" : "smooth" });
  if (reduced) return;
  await new Promise<void>((resolve, reject) => {
    let frame = 0, stable = 0, last = window.scrollY;
    const start = performance.now();
    const finish = (aborted = false) => {
      cancelAnimationFrame(frame); signal.removeEventListener("abort", abort);
      if (aborted) reject(new DOMException("Stopped", "AbortError")); else resolve();
    };
    const abort = () => finish(true);
    const tick = () => {
      if (signal.aborted) { finish(true); return; }
      const current = window.scrollY;
      stable = Math.abs(current - last) < 0.5 ? stable + 1 : 0;
      last = current;
      if ((stable >= 5 && performance.now() - start > 150) || performance.now() - start > 1600) finish();
      else frame = requestAnimationFrame(tick);
    };
    signal.addEventListener("abort", abort, { once: true });
    frame = requestAnimationFrame(tick);
  });
}

export default function AgentAssistant({ flight, flights, now, refresh, active, setSearch }: { flight: Flight; flights: Flight[]; now: number; refresh: () => Promise<void>; active: boolean; setSearch: (value: string) => void }) {
  const [text, setText] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [visual, setVisual] = useState<Visual | null>(null);
  const [steps, setSteps] = useState<string[]>([]);
  const [snapshot, setSnapshot] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const snapshotStream = useRef<MediaStream | null>(null);
  const snapshotGeneration = useRef(0);
  useEffect(() => () => { if (snapshot) URL.revokeObjectURL(snapshot); }, [snapshot]);
  useEffect(() => () => { snapshotGeneration.current++; snapshotStream.current?.getTracks().forEach((track) => track.stop()); }, []);
  const highlightRef = useRef<HTMLDivElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const target = visual?.target;
    if (!target) return;
    let frame = 0;
    let previousBounds = "";
    let scrollTimer = 0;
    const followScroll = () => {
      if (cursorRef.current) cursorRef.current.style.transition = "none";
      window.clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(() => { if (cursorRef.current) cursorRef.current.style.transition = ""; }, 150);
    };
    window.addEventListener("scroll", followScroll, true);
    const track = () => {
      if (!target.isConnected) return;
      const rect = target.getBoundingClientRect();
      const bounds = `${rect.left},${rect.top},${rect.width},${rect.height},${innerWidth},${innerHeight}`;
      if (bounds !== previousBounds) {
        previousBounds = bounds;
        if (highlightRef.current) Object.assign(highlightRef.current.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
        if (cursorRef.current) Object.assign(cursorRef.current.style, { left: `${Math.max(20, Math.min(innerWidth - 45, rect.left + rect.width / 2))}px`, top: `${Math.max(20, Math.min(innerHeight - 45, rect.top + rect.height / 2))}px` });
      }
      frame = requestAnimationFrame(track);
    };
    track();
    return () => { cancelAnimationFrame(frame); window.clearTimeout(scrollTimer); window.removeEventListener("scroll", followScroll, true); if (cursorRef.current) cursorRef.current.style.transition = ""; };
  }, [visual?.target]);
  const runningAnimation = useRef<AbortController | null>(null);
  const expectedFlight = useRef<number | null>(null);
  const latest = useRef({ flight, now });
  latest.current = { flight, now };
  useEffect(() => { if (!active) { runningAnimation.current?.abort(); snapshotGeneration.current++; snapshotStream.current?.getTracks().forEach((track) => track.stop()); setCapturing(false); } }, [active]);
  useEffect(() => { if (expectedFlight.current != null && expectedFlight.current !== flight.id) runningAnimation.current?.abort(); }, [flight.id]);
  useEffect(() => () => runningAnimation.current?.abort(), []);
  async function animate(signal: AbortSignal, comprehensive: boolean) {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const steps = [
      { selector: "#control-tab-summary", label: "Open flight overview", click: true },
      { selector: "[data-agent-times]", label: "Check flight times", click: false },
      { selector: "#control-tab-tasks", label: "Open task progress", click: true },
      ...(comprehensive ? [
        { selector: "[data-agent-task-heading]", label: "Review turnaround progress", click: false },
        { selector: "#control-tab-docs", label: "Open flight documents", click: true },
        { selector: "[data-agent-doc-heading]", label: "Review eLoadsheet", click: false },
      ] : []),
      { selector: "#control-tab-summary", label: "Return to overview and prepare recommendations", click: true },
    ];
    for (const step of steps) {
      if (signal.aborted) throw new DOMException("Stopped", "AbortError");
      const target = document.querySelector<HTMLElement>(step.selector);
      if (!target) throw new Error(`Could not find interface element: ${step.label}.`);
      await reveal(target, signal, reduced);
      const rect = target.getBoundingClientRect();
      setVisual({ label: step.label, x: Math.max(20, Math.min(innerWidth - 30, rect.left + rect.width / 2)), y: Math.max(20, Math.min(innerHeight - 30, rect.top + rect.height / 2)), left: rect.left, top: rect.top, width: rect.width, height: rect.height, clicking: false, target });
      await wait(reduced ? 100 : 750, signal);
      if (step.click) {
        setVisual((v) => v && { ...v, clicking: true });
        target.click(); // These are read-only navigation tabs, never operational action buttons.
        await wait(reduced ? 50 : 300, signal);
      } else await wait(reduced ? 50 : 300, signal);
      setSteps((current) => [...current, step.label]);
    }
  }
  async function findFlight(number: string, targetFlight: Flight, signal: AbortSignal) {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const input = document.querySelector<HTMLInputElement>('.flights input[type="search"]');
    if (!input) throw new Error("Could not find the flight search field.");
    await reveal(input, signal, reduced);
    const rect = input.getBoundingClientRect();
    setVisual({ label: `Find ${number.toUpperCase()}`, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, left: rect.left, top: rect.top, width: rect.width, height: rect.height, clicking: false, target: input });
    await wait(reduced ? 50 : 400, signal);
    input.focus({ preventScroll: true });
    setSearch("");
    for (let i = 1; i <= number.length; i++) {
      if (signal.aborted) throw new DOMException("Stopped", "AbortError");
      setSearch(number.slice(0, i).toUpperCase());
      await wait(reduced ? 5 : 85, signal);
    }
    setSteps((current) => [...current, `Entered ${number.toUpperCase()} in flight search`]);
    let button: HTMLElement | null = null;
    for (let attempt = 0; attempt < 20 && !button; attempt++) {
      await wait(50, signal);
      button = document.querySelector<HTMLElement>(`[data-agent-flight="${targetFlight.id}"]`);
    }
    if (!button) throw new Error("Could not open the search result. Please select the flight manually.");
    await reveal(button, signal, reduced);
    const row = button.getBoundingClientRect();
    setVisual({ label: `Select ${number.toUpperCase()}`, x: row.left + row.width / 2, y: row.top + row.height / 2, left: row.left, top: row.top, width: row.width, height: row.height, clicking: false, target: button });
    await wait(reduced ? 50 : 650, signal);
    expectedFlight.current = targetFlight.id;
    setVisual((v) => v && { ...v, clicking: true });
    button.click();
    for (let attempt = 0; attempt < 30 && latest.current.flight.id !== targetFlight.id; attempt++) await wait(50, signal);
    if (latest.current.flight.id !== targetFlight.id) throw new Error("Could not verify the selected flight.");
    setSteps((current) => [...current, `Selected ${fno(targetFlight)}`]);
    await wait(reduced ? 50 : 300, signal);
  }
  const predicted = predictTobt(flight, now);
  const needsConfirmation = flight.tobt != null && tobtAction(flight.tobt, predicted) === "confirm";

  async function run(intent: string) {
    const query = intent.trim();
    if (!query || busy || runningAnimation.current) return;
    const normalized = normalize(query);
    const mentioned = mentionedFlight(normalized);
    const matches = mentioned ? matchFlights(flights, mentioned) : [];
    const comprehensive = /toan dien|tong the|full review|comprehensive|end.to.end/.test(normalized);
    const controller = new AbortController();
    runningAnimation.current = controller;
    expectedFlight.current = flight.id;
    setSteps([]);
    setMessages((current) => [...current.map((message) => ({ ...message, proposal: undefined })), { id: Date.now(), author: "user", text: query }]);
    setText(""); setError(""); setBusy(true);
    try {
      if (mentioned && matches.length === 1) await findFlight(mentioned, matches[0], controller.signal);
      if ((!mentioned || matches.length === 1) && /toan dien|tong the|comprehensive|full review|end.to.end|tobt|gio khoi hanh|gio cat canh|kiem tra|nguy co|tre|phan tich|xu ly|check|risk|delay|tom tat|tien do|trang thai|summary|summarize|status|progress/.test(normalized)) await animate(controller.signal, comprehensive);
      if (!controller.signal.aborted) {
        const { flight: current, now: currentTime } = latest.current;
        const forecast = predictTobt(current, currentTime);
        const shouldConfirm = current.tobt != null && tobtAction(current.tobt, forecast) === "confirm";
        const late = current.on_block == null ? [] : TASKS.filter((task) => taskState(task, current.on_block, currentTime, current.milestones[task.key]) === "late");
        const running = TASKS.filter((task) => current.milestones[task.key]?.started_at != null && current.milestones[task.key]?.finished_at == null);
        const next = rampEvents(current, currentTime).next;
        const time = `STD ${hhmm(current.std)} · Current TOBT ${current.tobt == null ? "not available" : hhmm(current.tobt)} · predicted ${hhmm(forecast)}.`;
        const risk = late.length ? `Overdue tasks: ${late.map((task) => task.label).join(", ")}.` : current.on_block == null && windowAtRisk(current.eta, current.std) ? "The planned turnaround window may be insufficient." : "No overdue tasks have been detected.";
        let answer: string;
        let canConfirm = false;
        if (mentioned && matches.length !== 1) {
          answer = matches.length === 0 ? `Flight ${mentioned.toUpperCase()} was not found among active flights.` : `There are multiple flights numbered ${mentioned.toUpperCase()}. Please select the correct flight before continuing.`;
        } else if (comprehensive) {
          const document = current.loadsheet ? `eLoadsheet v${current.loadsheet.version}: ${current.loadsheet.status}.` : "No eLoadsheet is available.";
          answer = `Completed the review of ${fno(current)}:\n1. Times: ${time}\n2. Progress: ${risk} In progress: ${running.length ? running.map((task) => task.label).join(", ") : "not available"}.\n3. Documents: ${document}\n4. Next: ${next.label}.\n${shouldConfirm ? "Recommendation: review and confirm the new TOBT." : late.length ? "Recommendation: check the overdue tasks with the responsible team." : "Recommendation: continue monitoring the next milestones."}`;
          canConfirm = shouldConfirm;
        } else if (/tobt|gio khoi hanh|gio cat canh/.test(normalized)) {
          answer = `Read the flight data and calculated TOBT using the current rules.\n${time}\n${shouldConfirm ? "The change requires coordinator confirmation before it is applied." : "There is currently no TOBT change requiring manual confirmation."}`;
          canConfirm = shouldConfirm;
        } else if (/kiem tra|nguy co|tre|phan tich|xu ly|check|risk|delay/.test(normalized)) {
          answer = `Reviewed flight times and progress for ${fno(current)}.\n${risk}\n${time}\n${late.length ? "Recommendation: check overdue tasks with the responsible team and monitor TOBT." : "Recommendation: continue monitoring progress and upcoming milestones."}${shouldConfirm ? " A TOBT change is awaiting your confirmation." : ""}`;
          canConfirm = shouldConfirm;
        } else if (/tom tat|tien do|trang thai|summary|summarize|status|progress/.test(normalized)) {
          answer = `Summarized the progress of ${fno(current)}.\nOn-block: ${current.on_block == null ? "not recorded" : hhmm(current.on_block)}.\nIn progress: ${running.length ? running.map((task) => task.label).join(", ") : "not available"}.\nNext milestone: ${next.label}.\n${time}`;
        } else {
          answer = "This demo supports a limited set of requests. Try “Review flight end to end”, “Check delay risk”, “Summarize progress”, or “Check TOBT”.";
        }
        const proposal = canConfirm && current.tobt != null ? { flightId: current.id, previous: current.tobt, predicted: forecast } : undefined;
        setMessages((currentMessages) => [...currentMessages, { id: Date.now() + 1, author: "agent", text: answer, proposal }]);
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") setSteps((current) => [...current, "Workflow stopped before completion"]);
      else setError(errText(e));
    } finally {
      if (runningAnimation.current === controller) { runningAnimation.current = null; expectedFlight.current = null; setVisual(null); setBusy(false); }
    }
  }
  async function confirm(proposal: NonNullable<Message["proposal"]>) {
    if (busy || !needsConfirmation || runningAnimation.current || proposal.flightId !== flight.id) return;
    const controller = new AbortController();
    runningAnimation.current = controller;
    expectedFlight.current = flight.id;
    setBusy(true); setError("");
    try {
      const target = document.querySelector<HTMLElement>('[data-tour="confirm"]');
      if (target) {
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        await reveal(target, controller.signal, reduced);
        const rect = target.getBoundingClientRect();
        setVisual({ label: "Prepare TOBT confirmation", x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, left: rect.left, top: rect.top, width: rect.width, height: rect.height, clicking: false, target });
        await wait(reduced ? 100 : 750, controller.signal);
        setVisual((v) => v && { ...v, clicking: true });
        await wait(reduced ? 50 : 250, controller.signal);
      }
      const current = latest.current;
      if (controller.signal.aborted) return;
      if (current.flight.id !== proposal.flightId || current.flight.tobt !== proposal.previous || predictTobt(current.flight, current.now) !== proposal.predicted || tobtAction(current.flight.tobt, proposal.predicted) !== "confirm") throw new Error("TOBT has changed. Review it before confirming.");
      // The user explicitly approved this write; the server still checks the account's role.
      setVisual(null);
      const result = await api.confirmTobt(proposal.flightId, proposal.predicted, proposal.previous);
      setMessages((current) => current.map((message) => ({ ...message, proposal: undefined })));
      setSteps((current) => [...current, `Sent TOBT confirmation for ${hhmm(result.tobt)}`]);
      try {
        const snapshot = await api.poll();
        const verified = snapshot.flights.find((item) => item.id === proposal.flightId);
        const verification = !verified ? "The flight was not found in the refreshed data." : verified.tobt === result.tobt ? `Verified: TOBT for ${fno(verified)} is ${hhmm(verified.tobt)}.` : `The refreshed TOBT is ${verified.tobt == null ? "not available" : hhmm(verified.tobt)}, which differs from ${hhmm(result.tobt)}. Please review it.`;
        setMessages((current) => [...current, { id: Date.now(), author: "agent", text: verification }]);
        setSteps((current) => [...current, verified?.tobt === result.tobt ? "Verified TOBT after the update" : "Could not verify the updated TOBT"]);
      } catch {
        setMessages((current) => [...current, { id: Date.now(), author: "agent", text: "TOBT confirmation was sent, but the data could not be refreshed. Please verify manually." }]);
        setSteps((current) => [...current, "Could not refresh TOBT"]);
      }
      await refresh();
    } catch (e) { if (!(e instanceof DOMException && e.name === "AbortError")) setError(errText(e)); }
    finally { if (runningAnimation.current === controller) { runningAnimation.current = null; expectedFlight.current = null; setVisual(null); setBusy(false); } }
  }
  async function captureScreen() {
    if (capturing) return;
    if (!navigator.mediaDevices?.getDisplayMedia) { setError("This browser does not support screenshots through screen sharing."); return; }
    const generation = ++snapshotGeneration.current;
    setCapturing(true);
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      if (generation !== snapshotGeneration.current) return;
      snapshotStream.current = stream;
      const video = document.createElement("video");
      video.srcObject = stream;
      await video.play();
      if (generation !== snapshotGeneration.current) return;
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const context = canvas.getContext("2d");
      if (!context || !canvas.width || !canvas.height) throw new Error("Could not read an image from the selected screen.");
      context.drawImage(video, 0, 0);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("Could not create the screenshot.");
      if (generation !== snapshotGeneration.current) return;
      setSnapshot(URL.createObjectURL(blob));
      setSteps((current) => [...current, "Captured the screen source you selected"]);
      setError("");
    } catch (e) {
      if (generation === snapshotGeneration.current && !(e instanceof DOMException && e.name === "NotAllowedError")) setError(errText(e));
    } finally {
      stream?.getTracks().forEach((track) => track.stop());
      if (snapshotStream.current === stream) snapshotStream.current = null;
      if (generation === snapshotGeneration.current) setCapturing(false);
    }
  }
  const submit = (event: FormEvent) => { event.preventDefault(); run(text); };
  return <Card className="card agent-card">
    <div className="agent-heading"><div><h3><Bot20Regular /> TurnSync Agent</h3><small>Turnaround assistant · {fno(flight)}</small></div><Badge appearance="tint" color="informative">Demo mock</Badge></div>
    <p className="agent-intro">Enter a request to review the selected flight. Responses follow predefined scenarios and do not use AI.</p>
    <div className="agent-examples">{examples.map((example) => <Button key={example} size="small" appearance="outline" onClick={() => run(example)} disabled={busy}>{example}</Button>)}</div>
    <div className="agent-messages" role="log" aria-live="polite" aria-label="Assistant conversation">
      {messages.length === 0 && <p className="hint">Try: “Check delay risk and suggest what to do.”</p>}
      {messages.map((message) => <div className={`agent-message ${message.author}`} key={message.id}>
        <b>{message.author === "user" ? "You" : "TurnSync Agent"}</b><p>{message.text}</p>
        {message.proposal && message.proposal.flightId === flight.id && needsConfirmation && <><p>TOBT: {hhmm(message.proposal.previous)} → {hhmm(message.proposal.predicted)}</p><Button appearance="primary" size="small" disabled={busy} onClick={() => confirm(message.proposal!)}>Confirm TOBT update</Button></>}
      </div>)}
    </div>
    <Button size="small" appearance="subtle" onClick={captureScreen} disabled={capturing}>{capturing ? "Capturing…" : "Capture screen…"}</Button>
    {snapshot && <div className="agent-snapshot"><img src={snapshot} alt="Screenshot of the selected screen" /><Button size="small" onClick={() => setSnapshot(null)}>Remove image</Button></div>}
    {steps.length > 0 && <Accordion collapsible defaultOpenItems={["activity"]} className="agent-activity"><AccordionItem value="activity"><AccordionHeader>Activity log ({steps.length})</AccordionHeader><AccordionPanel><ol>{steps.map((step, index) => <li key={index}>{step}</li>)}</ol></AccordionPanel></AccordionItem></Accordion>}
    {visual && <MessageBar intent="info"><MessageBarBody>Simulating: {visual.label}</MessageBarBody><Button size="small" onClick={() => runningAnimation.current?.abort()}>Stop</Button></MessageBar>}
    {visual && createPortal(<div className="agent-automation" aria-hidden="true">
      <div className="agent-aura" />
      <div ref={highlightRef} className="agent-highlight" style={{ left: visual.left, top: visual.top, width: visual.width, height: visual.height }} />
      <div ref={cursorRef} className={`agent-cursor ${visual.clicking ? "clicking" : ""}`} style={{ left: visual.x, top: visual.y }}><Cursor32Filled /><span>{visual.label}</span></div>
    </div>, document.body)}
    {error && <MessageBar intent="error"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
    <form className="agent-form" onSubmit={submit}><Input aria-label="Assistant request" placeholder="Enter a request for this flight…" value={text} onChange={(_, data) => setText(data.value)} /><Button type="submit" appearance="primary" icon={<Send20Regular />} disabled={!text.trim() || busy}>Send</Button></form>
  </Card>;
}
