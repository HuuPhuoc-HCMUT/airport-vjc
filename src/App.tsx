import { useCallback, useEffect, useRef, useState } from "react";
import { api, onSignedOut } from "./api";
import type { Flight, } from "../server/db";
import type { SessionUser } from "../server/session";
import { isGuest, tourFlightNo, type Role } from "./logic";
import Logo from "./Logo";
import { LogoutIcon, MoonIcon, SunIcon } from "./icons";
import Ramp from "./views/Ramp";
import Control from "./views/Control";
import Occ from "./views/Occ";
import LoadControl from "./views/LoadControl";
import Captain from "./views/Captain";
import Admin from "./views/Admin";
import AuthPage from "./views/Auth";
import Tour from "./views/Tour";
import { errText, initials } from "./views/util";
import "./App.css";

const VIEWS: Record<Role, typeof Ramp> = {
  Ramp, "Turnaround Control": Control, "Load Control": LoadControl, "Captain EFB": Captain, OCC: Occ,
};
const AREA: Record<Role | "Admin", string> = {
  Ramp: "Ramp", "Turnaround Control": "Ops Hub · TSN", "Load Control": "Load Control", "Captain EFB": "EFB · Documents", OCC: "OCC", Admin: "Admin",
};
type Theme = "light" | "dark";

export default function App() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [ready, setReady] = useState(false); // false until the server says whether a session cookie is still valid
  const [notice, setNotice] = useState("");
  const [flights, setFlights] = useState<Flight[]>([]);
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState("");
  const [online, setOnline] = useState(true);
  const [theme, setTheme] = useState<Theme>(() =>
    (localStorage.getItem("theme") as Theme | null) ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  const inflight = useRef(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("theme", theme);
  }, [theme]);

  const signOut = useCallback((message = "") => { setUser(null); setFlights([]); setNotice(message); setError(""); }, []);
  useEffect(() => { onSignedOut.fn = () => signOut("Your session ended. Sign in again."); }, [signOut]);
  useEffect(() => { api.me().then(setUser).catch(() => {}).finally(() => setReady(true)); }, []);

  const refresh = useCallback(async () => {
    if (!user || user.kind !== "staff" || inflight.current) return; // a slow server must not pile up ticks
    inflight.current = true;
    try {
      const r = await api.poll();
      setFlights(r.flights); setNow(r.now); setError(""); setOnline(true);
    } catch (e) { if (e !== "Please sign in.") { setError(errText(e)); setOnline(false); } } // a lost session is handled by onSignedOut
    finally { inflight.current = false; }
  }, [user]);

  // Ramp tablets sync every 10 s (or on the Sync button); dashboards keep the 1 s pace the 5 s milestone target needs.
  const syncMs = user?.role === "Ramp" ? 10_000 : 1_000;
  useEffect(() => {
    if (!user) return;
    refresh();
    const sync = setInterval(refresh, syncMs);
    const clock = setInterval(() => setNow(Date.now()), 1000); // late-task colours move without a server call
    return () => { clearInterval(sync); clearInterval(clock); };
  }, [user, refresh, syncMs]);

  // A playground guest sees and changes only their own flight (the server enforces it; this keeps the lists short).
  const guest = user?.kind === "staff" && isGuest(user.username);
  const own = guest ? flights.find((f) => f.flight_no === tourFlightNo(user.id)) ?? null : null;
  const shown = guest ? flights.filter((f) => f === own) : flights;
  async function newTour() { await api.logout(); setUser(await api.startTour()); setFlights([]); }

  const View = user?.kind === "staff" && user.role ? VIEWS[user.role] : null;
  const next = theme === "dark" ? "light" : "dark";
  const area = user ? AREA[user.kind === "admin" ? "Admin" : user.role!] : "";

  return (
    <>
      <header className="topbar">
        <Logo size={28} />
        {area && <span className="area">{area}</span>}
        <span className="spacer" />
        {user?.kind === "staff" && <button className={`conn ${online ? "" : "off"}`} onClick={refresh} title="Sync now"><i />{online ? "Online" : "Offline"}</button>}
        <button className="icon" onClick={() => setTheme(next)} aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`}>
          {theme === "dark" ? <SunIcon /> : <MoonIcon />}
        </button>
        {user && <span className="who"><b>{user.username}</b><small>{user.kind === "admin" ? "Admin" : user.role}</small></span>}
        {user && <span className="avatar" aria-hidden="true">{initials(user.username)}</span>}
        {user && <button className="icon" onClick={() => { api.logout().catch(() => {}); signOut(); }} aria-label="Sign out" title="Sign out"><LogoutIcon /></button>}
      </header>
      {error && <p className="alert banner">{error}</p>}
      <main>
        {!ready ? null : !user ? <AuthPage notice={notice} onSignedIn={(u) => { setUser(u); setNotice(""); }} />
          : user.kind === "admin" ? <Admin />
          : View ? <View flights={shown} now={now} refresh={refresh} /> : <p className="alert">This account has no role.</p>}
      </main>
      {guest && <Tour user={user!} flight={own} now={now} refresh={refresh} onUser={setUser} onNew={newTour} />}
    </>
  );
}
