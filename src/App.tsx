import { FluentProvider, webDarkTheme, webLightTheme, Avatar, PresenceBadge, Spinner, Toolbar, ToolbarButton, Tooltip } from "@fluentui/react-components";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { activeToken, api, onSignedOut, signOutAll } from "./api";
import type { Flight, } from "../server/db";
import type { SessionUser } from "../server/session";
import { isGuest, tourFlightNo, type Role } from "./logic";
import Logo from "./Logo";
import { LogoutIcon, MoonIcon, SunIcon } from "./icons";
import AuthPage from "./views/Auth";
import { ErrorNotice } from "./views/widgets";
import { errText } from "./views/util";
import "./App.css";

const Ramp = lazy(() => import("./views/Ramp"));
const Control = lazy(() => import("./views/Control"));
const Occ = lazy(() => import("./views/Occ"));
const LoadControl = lazy(() => import("./views/LoadControl"));
const Captain = lazy(() => import("./views/Captain"));
const Admin = lazy(() => import("./views/Admin"));
const AccountSwitcher = lazy(() => import("./views/AccountSwitcher"));
const Tour = lazy(() => import("./views/Tour"));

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
    const requestedToken = activeToken();
    try {
      const r = await api.poll();
      if (activeToken() !== requestedToken) return;
      setFlights(r.flights); setNow(r.now); setError(""); setOnline(true);
    } catch (e) { if (activeToken() === requestedToken && e !== "Please sign in.") { setError(errText(e)); setOnline(false); } } // a lost session is handled by onSignedOut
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
    <FluentProvider theme={theme === "dark" ? webDarkTheme : webLightTheme} className="app-provider">
      <header><FluentProvider theme={webDarkTheme} className="topbar">
        <Logo size={28} />
        {area && <span className="area">{area}</span>}
        <span className="spacer" />
        <Toolbar className="top-actions" aria-label="Application controls">
        {user?.kind === "staff" && <ToolbarButton appearance="subtle" icon={<PresenceBadge status={online ? "available" : "offline"} aria-hidden="true" />} onClick={refresh} title="Sync now">{online ? "Online" : "Offline"}</ToolbarButton>}
        <Tooltip content={`Switch to ${next} mode`} relationship="label"><ToolbarButton appearance="subtle" icon={theme === "dark" ? <SunIcon /> : <MoonIcon />} onClick={() => setTheme(next)} aria-label={`Switch to ${next} mode`} /></Tooltip>
        {user && !guest && <Suspense fallback={null}><AccountSwitcher user={user} onSwitch={(nextUser) => { setFlights([]); setError(""); setNotice(""); setOnline(true); setUser(nextUser); }} /></Suspense>}
        {user && <span className="who"><b>{user.username}</b><small>{user.kind === "admin" ? "Admin" : user.role}</small></span>}
        {user && <Avatar name={user.username} size={28} aria-hidden="true" />}
        {user && <Tooltip content="Sign out" relationship="label"><ToolbarButton appearance="subtle" icon={<LogoutIcon />} onClick={() => { signOutAll().catch(() => {}); signOut(); }} aria-label="Sign out" /></Tooltip>}
        </Toolbar>
      </FluentProvider></header>
      {error && <ErrorNotice>{error}</ErrorNotice>}
      <main>
        <Suspense fallback={<Spinner label="Loading view" />}>
          {!ready ? <Spinner label="Loading session" /> : !user ? <AuthPage notice={notice} onSignedIn={(u) => { setUser(u); setNotice(""); }} />
            : user.kind === "admin" ? <Admin />
            : View ? <View flights={shown} now={now} refresh={refresh} /> : <ErrorNotice>This account has no role.</ErrorNotice>}
        </Suspense>
      </main>
      {guest && <Suspense fallback={null}><Tour user={user!} flight={own} now={now} refresh={refresh} onUser={setUser} onNew={newTour} /></Suspense>}
    </FluentProvider>
  );
}
