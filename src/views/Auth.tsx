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
      <div className="auth playground">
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
        {msg && <p className="alert">{msg}</p>}
        <button className="primary big" disabled={busy} onClick={start}>Start tour</button>
        {!play && <div className="modes">
          <button onClick={() => choose("admin")}><ShieldIcon /><b>Admin</b></button>
          <button onClick={() => choose("staff")}><PlaneIcon /><b>Airport staff</b></button>
        </div>}
      </div>
    );

  if (!mode)
    return (
      <div className="auth">
        <h1>Sign in</h1>
        {msg && <p className="alert">{msg}</p>}
        <div className="modes">
          <button onClick={() => choose("admin")}><ShieldIcon /><b>Admin</b></button>
          <button onClick={() => choose("staff")}><PlaneIcon /><b>Airport staff</b></button>
        </div>
      </div>
    );

  return (
    <form className="auth" onSubmit={submit}>
      <button type="button" className="icon" onClick={() => choose(null)} aria-label="Back" title="Back"><BackIcon /></button>
      <h1>{setup ? "Create the first admin" : mode === "admin" ? "Admin sign in" : "Airport staff sign in"}</h1>
      {mode === "staff" && users === 0 && <p className="alert">No accounts yet. An admin must sign in first and create staff accounts.</p>}
      <label>Username<input autoFocus autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} /></label>
      <label>Password<input type="password" autoComplete={setup ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      {setup && <label>Repeat password<input type="password" autoComplete="new-password" value={password2} onChange={(e) => setPassword2(e.target.value)} /></label>}
      {msg && <p className="alert">{msg}</p>}
      <button type="submit" className="primary" disabled={busy || !username || !password || (mode === "staff" && users === 0)}>
        {setup ? "Create account" : "Sign in"}
      </button>
    </form>
  );
}
