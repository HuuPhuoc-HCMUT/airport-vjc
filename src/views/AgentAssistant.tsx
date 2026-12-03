import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Badge, Button, Field, Input, MessageBar, MessageBarBody, Portal, Spinner, Textarea, Tooltip } from "@fluentui/react-components";
import { Bot20Regular, Camera20Regular, Checkmark20Regular, ChevronDown20Regular, ChevronUp20Regular, Cursor32Filled, Dismiss20Regular, Send20Regular, Stop20Regular } from "@fluentui/react-icons";
import type { Flight } from "../../server/db";
import { TASKS, briefingIssues, predictTobt, rampEvents, taskState, tobtAction, turnaroundProgress, windowAtRisk, type TurnaroundBriefing } from "../logic";
import { api } from "../api";
import { errText, fno, hhmm } from "./util";
import { cursorPoint, cursorTravelDuration, matchFlights, mentionedFlight, verticalScrollOffset, type CursorPoint } from "./agentMotion";

type BriefingProposal = { flightId: number; draft: TurnaroundBriefing };
type Message = { id: number; author: "user" | "agent"; text: string; proposal?: { flightId: number; previous: number; predicted: number }; briefing?: BriefingProposal; report?: { flightId: number; title: string; metrics: { label: string; value: string }[]; sections: { title: string; text: string }[] } };
const examples = ["Review flight end to end", "Check delay risk", "Summarize progress", "Check TOBT", "Prepare turnaround briefing"];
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

export default function AgentAssistant({ flight, flights, now, refresh, active, setSearch, briefing, onBriefingChange, onRunningChange }: { flight: Flight; flights: Flight[]; now: number; refresh: () => Promise<void>; active: boolean; setSearch: (value: string) => void; briefing: TurnaroundBriefing; onBriefingChange: (value: TurnaroundBriefing) => void; onRunningChange: (value: boolean) => void }) {
  const [text, setText] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [busy, setBusy] = useState(false);
  const [briefingInput, setBriefingInput] = useState<BriefingProposal | null>(null);
  useEffect(() => { onRunningChange(busy); return () => onRunningChange(false); }, [busy, onRunningChange]);
  const [error, setError] = useState("");
  const [visual, setVisual] = useState<Visual | null>(null);
  const [steps, setSteps] = useState<string[]>([]);
  const [activityOpen, setActivityOpen] = useState(false);
  const [activityDismissed, setActivityDismissed] = useState(false);
  const [outcome, setOutcome] = useState<"complete" | "stopped" | "error">("complete");
  const activityEnd = useRef<HTMLLIElement>(null);
  useEffect(() => { if (activityOpen) activityEnd.current?.scrollIntoView({ block: "nearest" }); }, [steps.length, activityOpen]);
  const [snapshot, setSnapshot] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const snapshotStream = useRef<MediaStream | null>(null);
  const snapshotGeneration = useRef(0);
  useEffect(() => () => { if (snapshot) URL.revokeObjectURL(snapshot); }, [snapshot]);
  useEffect(() => () => { snapshotGeneration.current++; snapshotStream.current?.getTracks().forEach((track) => track.stop()); }, []);
  const highlightRef = useRef<HTMLDivElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  const cursorPosition = useRef<CursorPoint | null>(null);
  const originPoint = () => {
    const trigger = document.querySelector(".agent-form button")?.getBoundingClientRect();
    return cursorPosition.current ?? { x: trigger ? trigger.left + trigger.width / 2 : innerWidth / 2, y: trigger ? trigger.top + trigger.height / 2 : innerHeight / 2 };
  };
  useLayoutEffect(() => {
    const target = visual?.target;
    if (!target) return;
    let frame = 0;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const origin = originPoint();
    const initial = target.getBoundingClientRect();
    const duration = cursorTravelDuration(origin, { x: initial.left + initial.width / 2, y: initial.top + initial.height / 2 }, initial.width);
    const started = performance.now();
    const track = () => {
      if (!target.isConnected) return;
      const rect = target.getBoundingClientRect();
      const destination = { x: Math.max(12, Math.min(innerWidth - 36, rect.left + rect.width / 2)), y: Math.max(12, Math.min(innerHeight - 36, rect.top + rect.height / 2)) };
      const position = reduced ? destination : cursorPoint(origin, destination, (performance.now() - started) / duration);
      cursorPosition.current = position;
      if (highlightRef.current) Object.assign(highlightRef.current.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
      if (cursorRef.current) {
        Object.assign(cursorRef.current.style, { left: `${position.x}px`, top: `${position.y}px` });
        cursorRef.current.dataset.side = innerWidth - position.x < 260 ? "left" : "right";
      }
      frame = requestAnimationFrame(track);
    };
    track();
    return () => cancelAnimationFrame(frame);
  }, [visual?.target]);
  const runningAnimation = useRef<AbortController | null>(null);
  const expectedFlight = useRef<number | null>(null);
  const latest = useRef({ flight, now, briefing });
  latest.current = { flight, now, briefing };
  useEffect(() => { if (!active) { runningAnimation.current?.abort(); snapshotGeneration.current++; snapshotStream.current?.getTracks().forEach((track) => track.stop()); setCapturing(false); } }, [active]);
  useEffect(() => { if (expectedFlight.current != null && expectedFlight.current !== flight.id) runningAnimation.current?.abort(); setBriefingInput(null); }, [flight.id]);
  useEffect(() => () => runningAnimation.current?.abort(), []);
  async function pointAt(target: HTMLElement, label: string, signal: AbortSignal) {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    await reveal(target, signal, reduced);
    const rect = target.getBoundingClientRect();
    const destination = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    const duration = cursorTravelDuration(originPoint(), destination, rect.width);
    setVisual({ label, x: destination.x, y: destination.y, left: rect.left, top: rect.top, width: rect.width, height: rect.height, clicking: false, target });
    await wait(reduced ? 30 : duration + 140, signal);
  }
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
      await pointAt(target, step.label, signal);
      if (step.click) {
        setVisual((v) => v && { ...v, clicking: true });
        await wait(reduced ? 10 : 80, signal);
        target.click(); // These are read-only navigation tabs, never operational action buttons.
        await wait(reduced ? 40 : 180, signal);
      } else await wait(reduced ? 30 : 220, signal);
      setSteps((current) => [...current, step.label]);
    }
  }
  async function findFlight(number: string, targetFlight: Flight, signal: AbortSignal) {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const input = document.querySelector<HTMLInputElement>('.flights input[type="search"]');
    if (!input) throw new Error("Could not find the flight search field.");
    await pointAt(input, `Find ${number.toUpperCase()}`, signal);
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
    await pointAt(button, `Select ${number.toUpperCase()}`, signal);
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
    setActivityDismissed(false); setOutcome("complete");
    setBriefingInput(null);
    setMessages((current) => [...current.map((message) => ({ ...message, proposal: undefined, briefing: undefined })), { id: Date.now(), author: "user", text: query }]);
    setText(""); setError(""); setBusy(true);
    try {
      if (mentioned && matches.length === 1) await findFlight(mentioned, matches[0], controller.signal);
      if ((!mentioned || matches.length === 1) && /briefing|ban giao|nhap lieu|dien form/.test(normalized)) {
        setBriefingInput({ flightId: latest.current.flight.id, draft: { ...latest.current.briefing } });
        setMessages((current) => [...current, { id: Date.now() + 1, author: "agent", text: `Briefing details · ${fno(latest.current.flight)}`, report: undefined }]);
        return;
      }
      if ((!mentioned || matches.length === 1) && /toan dien|tong the|comprehensive|full review|end.to.end|tobt|gio khoi hanh|gio cat canh|kiem tra|nguy co|tre|phan tich|xu ly|check|risk|delay|tom tat|tien do|trang thai|summary|summarize|status|progress/.test(normalized)) await animate(controller.signal, comprehensive);
      if (!controller.signal.aborted) {
        const selected = latest.current.flight;
        const snapshot = comprehensive && (!mentioned || matches.length === 1) ? await api.poll() : null;
        const current = snapshot ? snapshot.flights.find((candidate) => candidate.id === selected.id) : selected;
        if (controller.signal.aborted) throw new DOMException("Stopped", "AbortError");
        if (!current || current.off_block != null) throw new Error("The selected flight is no longer active. Select another flight before reviewing.");
        const currentTime = snapshot?.now ?? latest.current.now;
        const forecast = predictTobt(current, currentTime);
        const shouldConfirm = current.tobt != null && tobtAction(current.tobt, forecast) === "confirm";
        const late = current.on_block == null ? [] : TASKS.filter((task) => taskState(task, current.on_block, currentTime, current.milestones[task.key]) === "late");
        const { completed, running, pending } = turnaroundProgress(current.milestones);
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
        const supported = comprehensive || /tobt|gio khoi hanh|gio cat canh|kiem tra|nguy co|tre|phan tich|xu ly|check|risk|delay|tom tat|tien do|trang thai|summary|summarize|status|progress/.test(normalized);
        const report: Message["report"] = supported && (!mentioned || matches.length === 1) ? {
          flightId: current.id,
          title: `${fno(current)} · ${comprehensive ? "Flight review" : /tobt/.test(normalized) ? "TOBT assessment" : /risk|delay|nguy co|tre/.test(normalized) ? "Delay risk" : "Progress update"}`,
          metrics: [{ label: "STD", value: hhmm(current.std) }, { label: "TOBT", value: current.tobt == null ? "—" : hhmm(current.tobt) }, { label: "Predicted", value: hhmm(forecast) }, { label: "Tasks completed", value: `${completed.length} / ${TASKS.length}` }],
          sections: [
            { title: "On-block", text: current.on_block == null ? "Not recorded by Ramp." : hhmm(current.on_block) },
            { title: "Completed", text: completed.length ? completed.map((task) => task.label).join(", ") : "No tasks completed yet." },
            { title: "In progress", text: running.length ? running.map((task) => task.label).join(", ") : "No tasks currently running." },
            { title: "Not started", text: pending.length ? pending.map((task) => task.label).join(", ") : "All tasks have been started." },
            { title: "Delay risk", text: risk },
            ...(comprehensive ? [{ title: "Documents", text: current.loadsheet ? `eLoadsheet v${current.loadsheet.version} · ${current.loadsheet.status}` : "No eLoadsheet available." }] : []),
            { title: "Next milestone", text: next.label },
            { title: "Recommendation", text: shouldConfirm ? "Review and confirm the revised TOBT." : late.length ? "Contact the team responsible for overdue tasks." : "Monitor upcoming milestones." },
            { title: "Reviewed at", text: `${hhmm(currentTime)}. Snapshot of the selected flight; run another review after new Ramp updates.` },
          ],
        } : undefined;
        setMessages((currentMessages) => [...currentMessages, { id: Date.now() + 1, author: "agent", text: answer, proposal, report }]);
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") { setOutcome("stopped"); setSteps((current) => [...current, "Workflow stopped before completion"]); }
      else { setOutcome("error"); setError(errText(e)); setSteps((current) => [...current, errText(e)]); }
    } finally {
      if (runningAnimation.current === controller) { runningAnimation.current = null; expectedFlight.current = null; setVisual(null); setBusy(false); }
    }
  }
  async function operateBriefing(proposal: BriefingProposal, save: boolean) {
    if (busy || runningAnimation.current || proposal.flightId !== flight.id || briefingIssues(proposal.draft).length) return;
    const controller = new AbortController();
    runningAnimation.current = controller; expectedFlight.current = flight.id;
    setBusy(true); setError(""); if (!save) setSteps([]); setActivityDismissed(false); setOutcome("complete");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    try {
      const tab = document.querySelector<HTMLElement>("#control-tab-briefing");
      if (!tab) throw new Error("Briefing tab is unavailable.");
      await pointAt(tab, "Open turnaround briefing", controller.signal);
      tab.click(); await wait(reduced ? 30 : 180, controller.signal);
      setSteps((current) => [...current, "Opened turnaround briefing"]);
      if (save) {
        if (JSON.stringify(latest.current.briefing) !== JSON.stringify(proposal.draft)) throw new Error("The briefing has changed. Fill and review it again before saving.");
        const button = document.querySelector<HTMLButtonElement>("[data-agent-save-briefing]");
        if (!button) throw new Error("Save draft is unavailable.");
        await pointAt(button, "Save approved local draft", controller.signal);
        if (latest.current.flight.id !== proposal.flightId || JSON.stringify(latest.current.briefing) !== JSON.stringify(proposal.draft)) throw new Error("The selected flight or draft changed. Please review again.");
        button.click();
        setSteps((current) => [...current, "Saved approved draft in this session"]);
        setMessages((current) => [...current.map((message) => ({ ...message, briefing: undefined })), { id: Date.now(), author: "agent", text: "Briefing draft saved in this session. No operational data was changed." }]);
      } else {
        let working = { ...latest.current.briefing };
        const fields = ["coordinator", "stand", "date", "time", "note"] as const;
        for (const field of fields) {
          const target = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-agent-field="${field}"]`);
          if (!target) throw new Error(`Briefing ${field} field is unavailable.`);
          await pointAt(target, `Enter ${field === "note" ? "briefing notes" : field}`, controller.signal);
          target.focus({ preventScroll: true });
          const value = proposal.draft[field];
          if (field === "date" || field === "time" || reduced || !value) {
            working = { ...working, [field]: value }; onBriefingChange(working);
            await wait(reduced ? 30 : 220, controller.signal);
          } else {
            for (let length = 0; length <= value.length; length++) {
              if (controller.signal.aborted || latest.current.flight.id !== proposal.flightId) throw new DOMException("Stopped", "AbortError");
              working = { ...working, [field]: value.slice(0, length) }; onBriefingChange(working);
              await wait(25 + length % 3 * 12, controller.signal);
            }
          }
          setSteps((current) => [...current, `Entered ${field === "note" ? "briefing notes" : field}`]);
        }
        setBriefingInput(null);
        setMessages((current) => [...current, { id: Date.now(), author: "agent", text: "Briefing ready for review", briefing: { flightId: proposal.flightId, draft: { ...proposal.draft } } }]);
        setSteps((current) => [...current, "Filled all fields · awaiting your approval"]);
      }
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === "AbortError") { setOutcome("stopped"); setSteps((current) => [...current, "Workflow stopped · unsaved fields retained"]); }
      else { setOutcome("error"); setError(errText(caught)); setSteps((current) => [...current, errText(caught)]); }
    } finally {
      if (runningAnimation.current === controller) { runningAnimation.current = null; expectedFlight.current = null; setBusy(false); setVisual(null); }
    }
  }
  async function confirm(proposal: NonNullable<Message["proposal"]>) {
    if (busy || !needsConfirmation || runningAnimation.current || proposal.flightId !== flight.id) return;
    const controller = new AbortController();
    runningAnimation.current = controller;
    expectedFlight.current = flight.id;
    setActivityDismissed(false); setOutcome("complete"); setSteps([]);
    setBusy(true); setError("");
    try {
      const target = document.querySelector<HTMLElement>('[data-tour="confirm"]');
      if (target) {
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        await pointAt(target, "Prepare TOBT confirmation", controller.signal);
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
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") { setOutcome("stopped"); setSteps((current) => [...current, "Workflow stopped before completion"]); }
      else { setOutcome("error"); setError(errText(e)); setSteps((current) => [...current, errText(e)]); }
    }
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
  return <section className="agent-card" aria-label="Flight review">
    <div className="agent-content">
    <div className="agent-heading"><div><h3><Bot20Regular /> TurnSync Agent</h3><small>Turnaround assistant · {fno(flight)}</small></div><Badge appearance="tint" color="informative">Demo mock</Badge></div>
    <p className="agent-intro">Enter a request to review the selected flight. Responses follow predefined scenarios and do not use AI.</p>
    <div className="agent-examples">{examples.map((example) => <Button key={example} size="small" appearance="outline" onClick={() => run(example)} disabled={busy}>{example}</Button>)}</div>
    <div className="agent-messages" role="log" aria-live="polite" aria-label="Assistant conversation">
      {messages.length === 0 && <p className="hint">Try: “Check delay risk and suggest what to do.”</p>}
      {messages.map((message) => <div className={`agent-message ${message.author}`} key={message.id}>
        <b>{message.author === "user" ? "You" : "TurnSync Agent"}</b>
        {message.report ? <div className="agent-report"><h4>{message.report.title}</h4><dl className="agent-metrics">{message.report.metrics.map((metric) => <div key={metric.label}><dt>{metric.label}</dt><dd>{metric.value}</dd></div>)}</dl>{message.report.sections.map((section) => <div key={section.title}><strong>{section.title}</strong><p>{section.text}</p></div>)}{message.report.flightId === flight.id && <Button size="small" appearance="outline" disabled={busy} onClick={() => run("Prepare turnaround briefing")}>Prepare briefing</Button>}</div> : <p>{message.text}</p>}
        {message.briefing && message.briefing.flightId === flight.id && <div className="agent-report"><dl className="agent-briefing-preview">{Object.entries(message.briefing.draft).map(([field, value]) => <div key={field}><dt>{field}</dt><dd>{value || "—"}</dd></div>)}</dl><Badge appearance="tint" color="warning">Not saved</Badge><Button size="small" appearance="primary" icon={<Checkmark20Regular />} disabled={busy} onClick={() => operateBriefing(message.briefing!, true)}>Approve & save local draft</Button></div>}
        {message.proposal && message.proposal.flightId === flight.id && needsConfirmation && <><p>TOBT: {hhmm(message.proposal.previous)} → {hhmm(message.proposal.predicted)}</p><Button appearance="primary" size="small" icon={<Checkmark20Regular />} disabled={busy} onClick={() => confirm(message.proposal!)}>Confirm TOBT update</Button></>}
      </div>)}
    </div>
    {briefingInput && briefingInput.flightId === flight.id && <form className="agent-briefing-input" onSubmit={(event) => { event.preventDefault(); operateBriefing(briefingInput, false); }}>
      <div className="split2"><h4>Briefing details</h4><Badge appearance="tint">Local draft</Badge></div>
      <Button size="small" appearance="outline" disabled={busy} onClick={() => setBriefingInput({ ...briefingInput, draft: { ...briefingInput.draft, coordinator: "Nguyen", note: "Monitor boarding progress and confirm readiness with Ramp." } })}>Use sample details</Button>
      <Field label="Draft coordinator" required><Input value={briefingInput.draft.coordinator} maxLength={80} disabled={busy} onChange={(_, data) => setBriefingInput({ ...briefingInput, draft: { ...briefingInput.draft, coordinator: data.value } })} /></Field>
      <Field label="Draft stand" required><Input value={briefingInput.draft.stand} maxLength={12} disabled={busy} onChange={(_, data) => setBriefingInput({ ...briefingInput, draft: { ...briefingInput.draft, stand: data.value } })} /></Field>
      <Field label="Draft date" required><Input type="date" value={briefingInput.draft.date} disabled={busy} onChange={(_, data) => setBriefingInput({ ...briefingInput, draft: { ...briefingInput.draft, date: data.value } })} /></Field>
      <Field label="Draft time (local)" required><Input type="time" value={briefingInput.draft.time} disabled={busy} onChange={(_, data) => setBriefingInput({ ...briefingInput, draft: { ...briefingInput.draft, time: data.value } })} /></Field>
      <Field label="Draft notes"><Textarea value={briefingInput.draft.note} maxLength={500} disabled={busy} onChange={(_, data) => setBriefingInput({ ...briefingInput, draft: { ...briefingInput.draft, note: data.value } })} /></Field>
      <Button type="submit" appearance="primary" icon={<Cursor32Filled />} disabled={busy || briefingIssues(briefingInput.draft).length > 0}>Fill briefing form</Button>
    </form>}
    <Button size="small" appearance="subtle" icon={capturing ? <Spinner size="tiny" /> : <Camera20Regular />} onClick={captureScreen} disabled={capturing}>{capturing ? "Capturing…" : "Capture screen…"}</Button>
    {snapshot && <div className="agent-snapshot"><img src={snapshot} alt="Screenshot of the selected screen" /><Tooltip content="Remove image" relationship="label"><Button size="small" icon={<Dismiss20Regular />} aria-label="Remove image" onClick={() => setSnapshot(null)} /></Tooltip></div>}
    {active && !activityDismissed && (busy || steps.length > 0) && <Portal><section className="agent-thinking" aria-label="Agent activity">
      <div className="agent-thinking-bar">
        {busy ? <Spinner size="tiny" /> : outcome === "complete" ? <Checkmark20Regular /> : <Stop20Regular />}
        <div className="agent-thinking-status" role="status"><strong>{busy ? "Thinking…" : outcome === "stopped" ? "Stopped" : outcome === "error" ? "Needs attention" : "Complete"}</strong><span>{visual?.label ?? steps.at(-1) ?? "Preparing workflow"}</span></div>
        <Tooltip content={activityOpen ? "Hide activity log" : "Show activity log"} relationship="label"><Button size="small" appearance="subtle" icon={activityOpen ? <ChevronDown20Regular /> : <ChevronUp20Regular />} aria-label="Activity log" aria-expanded={activityOpen} aria-controls="agent-floating-activity" onClick={() => setActivityOpen((current) => !current)} /></Tooltip>
        {busy ? <Tooltip content="Stop workflow" relationship="label"><Button size="small" appearance="subtle" className="agent-thinking-stop" icon={<Stop20Regular />} aria-label="Stop workflow" onClick={() => runningAnimation.current?.abort()} /></Tooltip> : <Tooltip content="Dismiss activity" relationship="label"><Button size="small" appearance="subtle" icon={<Dismiss20Regular />} aria-label="Dismiss activity" onClick={() => setActivityDismissed(true)} /></Tooltip>}
      </div>
      {activityOpen && <div className="agent-thinking-log" id="agent-floating-activity"><div className="split2"><strong>Activity log</strong><Badge appearance="tint">{steps.length} steps</Badge></div><ol>{steps.map((step, index) => <li ref={index === steps.length - 1 ? activityEnd : undefined} key={index}>{index === steps.length - 1 && outcome !== "complete" ? <Stop20Regular /> : <Checkmark20Regular />}<span>{step}</span></li>)}</ol>{busy && <div className="agent-thinking-current"><Spinner size="tiny" />{visual?.label ?? "Preparing workflow"}</div>}</div>}
    </section></Portal>}
    {visual && createPortal(<div className="agent-automation" aria-hidden="true">
      <div className="agent-aura" />
      <div ref={highlightRef} className="agent-highlight" style={{ left: visual.left, top: visual.top, width: visual.width, height: visual.height }} />
      <div ref={cursorRef} className={`agent-cursor ${visual.clicking ? "clicking" : ""}`} style={{ left: visual.x, top: visual.y }}><Cursor32Filled /><span>{visual.label}</span></div>
    </div>, document.body)}
    {error && <MessageBar intent="error"><MessageBarBody>{error}</MessageBarBody></MessageBar>}
    </div>
    <form className="agent-form" onSubmit={submit}><Input aria-label="Assistant request" placeholder="Enter a request for this flight…" value={text} onChange={(_, data) => setText(data.value)} /><Button type="submit" appearance="primary" icon={<Send20Regular />} disabled={!text.trim() || busy}>Send</Button></form>
  </section>;
}
