import { useEffect, useState, type FormEvent } from "react";
import { countUsers, createFirstAdmin, login } from "../db";
import type { SessionUser } from "../session";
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

  useEffect(() => { countUsers().then(setUsers).catch((e) => setMsg(String(e))); }, [mode]);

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
        await createFirstAdmin(name, password);
      }
      const r = await login(mode, name, password);
      if (r.ok) onSignedIn(r.user); else { setMsg(r.message); setPassword(""); }
    } catch (err) { setMsg(String((err as Error).message ?? err)); }
    finally { setBusy(false); }
  }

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
