import { useCallback, useEffect, useRef, useState } from "react";
import { listFlights, userActive, type Flight } from "./db";
import { seedDemo } from "./seed";
import { runEngine } from "./engine";
import { asSystem, setUser, type SessionUser } from "./session";
import { type Role } from "./logic";
import Logo from "./Logo";
import { LogoutIcon, MoonIcon, SunIcon } from "./icons";
import Ramp from "./views/Ramp";
import Control from "./views/Control";
import Occ from "./views/Occ";
import LoadControl from "./views/LoadControl";
import Captain from "./views/Captain";
import Admin from "./views/Admin";
import AuthPage from "./views/Auth";
import "./App.css";

const VIEWS: Record<Role, typeof Ramp> = {
  Ramp, "Turnaround Control": Control, "Load Control": LoadControl, "Captain EFB": Captain, OCC: Occ,
};
type Theme = "light" | "dark";

export default function App() {
  const [user, setUserState] = useState<SessionUser | null>(null);
  const [notice, setNotice] = useState("");
  const [flights, setFlights] = useState<Flight[]>([]);
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState("");
  const [theme, setTheme] = useState<Theme>(() =>
    (localStorage.getItem("theme") as Theme | null) ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  const seedOnce = useRef<Promise<void> | null>(null); // one seed at a time, even with overlapping ticks
  const inflight = useRef(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("theme", theme);
  }, [theme]);

  const signOut = useCallback((message = "") => { setUser(null); setUserState(null); setFlights([]); setNotice(message); setError(""); }, []);
  const signIn = (u: SessionUser) => { setUser(u); setUserState(u); setNotice(""); };

  const refresh = useCallback(async () => {
    if (!user || inflight.current) return; // a slow database must not pile up ticks
    inflight.current = true;
    try {
      if (!(await userActive(user.id))) return signOut("Your account was disabled.");
      if (user.kind === "staff") {
        if (!seedOnce.current) // first successful connection: an empty DB gets the demo flights
          seedOnce.current = (async () => { if (!(await listFlights()).length) await asSystem(seedDemo); })()
            .catch((e) => { seedOnce.current = null; throw e; });
        await seedOnce.current;
        let list = await listFlights();
        if (await runEngine(list, Date.now())) list = await listFlights();
        setFlights(list); setNow(Date.now());
      }
      setError("");
    } catch (e) { setError(String(e)); }
    finally { inflight.current = false; }
  }, [user, signOut]);

  // Ramp tablets sync every 10 s (or on the Sync button); dashboards keep the 1 s pace the 5 s milestone target needs.
  const syncMs = user?.role === "Ramp" ? 10_000 : 1_000;
  useEffect(() => {
    if (!user) return;
    refresh();
    const sync = setInterval(refresh, syncMs);
    const clock = setInterval(() => setNow(Date.now()), 1000); // late-task colours move without a database call
    return () => { clearInterval(sync); clearInterval(clock); };
  }, [user, refresh, syncMs]);

  const View = user?.kind === "staff" && user.role ? VIEWS[user.role] : null;
  const next = theme === "dark" ? "light" : "dark";

  return (
    <>
      <header className="app">
        <Logo />
        <span className="spacer" />
        {user && <span className="who"><b>{user.username}</b><small>{user.kind === "admin" ? "Admin" : user.role}</small></span>}
        <button className="icon" onClick={() => setTheme(next)} aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`}>
          {theme === "dark" ? <SunIcon /> : <MoonIcon />}
        </button>
        {user && <button className="icon" onClick={() => signOut()} aria-label="Sign out" title="Sign out"><LogoutIcon /></button>}
      </header>
      {error && <p className="alert banner">{error}</p>}
      <main>
        {!user ? <AuthPage notice={notice} onSignedIn={signIn} />
          : user.kind === "admin" ? <Admin />
          : View ? <View flights={flights} now={now} refresh={refresh} /> : <p className="alert">This account has no role.</p>}
      </main>
    </>
  );
}
