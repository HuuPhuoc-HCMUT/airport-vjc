import { ErrorNotice } from "./widgets";
import { Button, Card, Field, Input, MessageBar, MessageBarBody, Spinner, Tooltip } from "@fluentui/react-components";
import { useEffect, useState, type FormEvent } from "react";
import { api } from "../api";
import type { SessionUser } from "../../server/session";
import { BackIcon, PlaneIcon, ShieldIcon } from "../icons";

type Mode = "admin" | "staff";

export default function AuthPage({ notice, onSignedIn }: { notice: string; onSignedIn: (u: SessionUser) => void }) {
  const [mode, setMode] = useState<Mode | null>(null);
  const [users, setUsers] = useState<number | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [msg, setMsg] = useState(notice);
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState(false); // the server runs the playground (TURNSYNC_DEMO=1)
  const play = new URLSearchParams(location.search).has("play"); // the QR code opens /?play

  useEffect(() => { api.playground().then(setDemo).catch(() => {}); }, []);
  useEffect(() => { api.countUsers().then(setUsers).catch((e) => setMsg(String(e))); }, [mode]);

  const choose = (m: Mode | null) => { setMode(m); setUsername(""); setPassword(""); setPassword2(""); setMsg(""); };
  const setup = mode === "admin" && users === 0; // first run: no account exists yet, so the first admin is created here

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!mode || busy) return;
    setBusy(true);
    try {
      const name = username.trim().toLowerCase();
      if (setup) {
        if (password !== password2) return setMsg("The two passwords do not match.");
        await api.createFirstAdmin(name, password);
      }
      const r = await api.login(mode, name, password);
      if (r.ok) onSignedIn(r.user); else { setMsg(r.message); setPassword(""); }
    } catch (err) { setMsg(String((err as Error).message ?? err)); }
    finally { setBusy(false); }
  }

  async function start() {
    setBusy(true);
    try { onSignedIn(await api.startTour()); } catch (err) { setMsg(String((err as Error).message ?? err)); setBusy(false); }
  }

  if (!mode && demo)
    return (
      <Card className="auth playground">
        <h1>TurnSync playground</h1>
        <p>Turn an aircraft around in about 5 minutes. You play all five teams that share one digital turnaround record instead of paper and radio.</p>
        <h3>How it works</h3>
        <ul>
          <li>You get your own flight, landing in 5 minutes.</li>
          <li>A card at the bottom tells you the next step and which team you are. Tap <b>Switch to …</b> to change team.</li>
          <li>Every tap is saved on the server and shows up at once on every screen, including the presenter's.</li>
        </ul>
        <p className="hint"><b>Your 7 steps:</b> 1 OCC: inbound is late · 2 Turnaround Control: approve new TOBT · 3 Ramp: on-block · 4 Ramp: service the aircraft · 5 Load Control: send loadsheet · 6 Captain: sign · 7 Ramp: push back</p>
        <p className="hint">Demo data only. Others cannot change your flight.</p>
        {msg && <ErrorNotice>{msg}</ErrorNotice>}
        <Button appearance="primary" size="large" className="big" disabled={busy} onClick={start}>Start tour</Button>
        {!play && <div className="modes">
          <Button size="large" icon={<ShieldIcon />} onClick={() => choose("admin")}>Admin</Button>
          <Button size="large" icon={<PlaneIcon />} onClick={() => choose("staff")}>Airport staff</Button>
        </div>}
      </Card>
    );

  if (!mode)
    return (
      <Card className="auth">
        <h1>Sign in</h1>
        {msg && <ErrorNotice>{msg}</ErrorNotice>}
        <div className="modes">
          <Button size="large" icon={<ShieldIcon />} onClick={() => choose("admin")}>Admin</Button>
          <Button size="large" icon={<PlaneIcon />} onClick={() => choose("staff")}>Airport staff</Button>
        </div>
      </Card>
    );

  return (
    <form onSubmit={submit}><Card className="auth">
      <Tooltip content="Back" relationship="label"><Button type="button" appearance="subtle" icon={<BackIcon />} onClick={() => choose(null)} aria-label="Back" /></Tooltip>
      <h1>{setup ? "Create the first admin" : mode === "admin" ? "Admin sign in" : "Airport staff sign in"}</h1>
      {mode === "staff" && users === 0 && <MessageBar intent="warning"><MessageBarBody>No accounts yet. An admin must sign in first and create staff accounts.</MessageBarBody></MessageBar>}
      <Field label="Username"><Input autoFocus autoComplete="username" value={username} onChange={(_, data) => setUsername(data.value)} /></Field>
      <Field label="Password"><Input type="password" autoComplete={setup ? "new-password" : "current-password"} value={password} onChange={(_, data) => setPassword(data.value)} /></Field>
      {setup && <Field label="Repeat password"><Input type="password" autoComplete="new-password" value={password2} onChange={(_, data) => setPassword2(data.value)} /></Field>}
      {msg && <ErrorNotice>{msg}</ErrorNotice>}
      <Button type="submit" appearance="primary" className="primary" icon={busy ? <Spinner size="tiny" /> : undefined} disabled={busy || !username || !password || (mode === "staff" && users === 0)}>
        {setup ? "Create account" : "Sign in"}
      </Button>
    </Card></form>
  );
}
