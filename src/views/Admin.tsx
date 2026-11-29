import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ROLES, type Role } from "../logic";
import type { AuditEntry, UserRow } from "../../server/db";
import { api } from "../api";
import { Rail } from "./widgets";

const when = (ms: number | null) => (ms ? new Date(ms).toLocaleString() : "never");
type Tab = "accounts" | "audit" | "system";

function Accounts() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [err, setErr] = useState("");
  const [form, setForm] = useState({ username: "", password: "", kind: "staff" as "admin" | "staff", role: ROLES[0] as Role });
  const load = useCallback(() => api.listUsers().then(setUsers).catch((e) => setErr(String(e))), []);
  useEffect(() => { load(); }, [load]);

  async function add(e: FormEvent) {
    e.preventDefault();
    try {
      await api.createUser(form.username.trim().toLowerCase(), form.password, form.kind, form.kind === "staff" ? form.role : null);
      setForm({ ...form, username: "", password: "" }); setErr(""); await load();
    } catch (x) { setErr(String((x as Error).message ?? x)); }
  }
  const toggle = (u: UserRow) => api.setUserActive(u.id, !u.active).then(() => { setErr(""); return load(); }).catch((x) => setErr(String(x.message ?? x)));

  return (
    <div className="admin-grid">
      <section className="card">
        <h2>Add account</h2>
        <form className="form one" onSubmit={add}>
          <label>Username<input autoComplete="off" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></label>
          <label>Password<input type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></label>
          <label>Type
            <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as "admin" | "staff" })}>
              <option value="staff">Airport staff</option><option value="admin">Admin</option>
            </select>
          </label>
          {form.kind === "staff" && (
            <label>Role<select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>{ROLES.map((r) => <option key={r}>{r}</option>)}</select></label>
          )}
          {err && <p className="alert">{err}</p>}
          <button className="primary" disabled={!form.username || !form.password}>Create account</button>
        </form>
      </section>
      <section className="card">
        <h2>Accounts ({users.length})</h2>
        <div className="scroll">
          <table>
            <thead><tr><th>Username</th><th>Type</th><th>Role</th><th>Status</th><th>Created</th><th>Last sign-in</th><th /></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className={u.active ? "" : "off"}>
                  <td><b>{u.username}</b></td><td>{u.kind}</td><td>{u.role ?? "—"}</td>
                  <td>{u.active ? "active" : "disabled"}</td>
                  <td>{when(u.created_at)}{u.created_by ? ` by ${u.created_by}` : ""}</td><td>{when(u.last_login)}</td>
                  <td><button onClick={() => toggle(u)}>{u.active ? "Disable" : "Enable"}</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function Audit() {
  const [rows, setRows] = useState<AuditEntry[]>([]);
  const [filter, setFilter] = useState("");
  useEffect(() => { const load = () => api.audit(300).then(setRows).catch(() => {}); load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, []);
  const actions = [...new Set(rows.map((r) => r.action))].sort();
  return (
    <section className="card">
      <div className="toolbar">
        <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter by action">
          <option value="">All actions</option>{actions.map((a) => <option key={a}>{a}</option>)}
        </select>
      </div>
      <table>
        <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Detail</th></tr></thead>
        <tbody>{rows.filter((r) => !filter || r.action === filter).map((a) => <tr key={a.id}><td>{when(a.at)}</td><td>{a.actor}</td><td>{a.action}</td><td>{a.detail}</td></tr>)}</tbody>
      </table>
    </section>
  );
}

function System() {
  const [s, setS] = useState<Record<string, number | string> | null>(null);
  useEffect(() => { api.stats().then(setS).catch(() => {}); }, []);
  if (!s) return <p className="hint">Loading…</p>;
  const label = (k: string) => k.replace(/_/g, " ");
  return <section className="card"><div className="stats">{Object.entries(s).map(([k, v]) => <div key={k}><small>{label(k)}</small><b>{v}</b></div>)}</div></section>;
}

export default function Admin() {
  const [tab, setTab] = useState<Tab>("accounts");
  return (
    <div className="admin occ">
      <Rail value={tab} onPick={setTab} items={[["accounts", "Accounts"], ["audit", "Audit trail"], ["system", "System"]]} />
      <div className="body">
        {tab === "accounts" && <Accounts />}
        {tab === "audit" && <Audit />}
        {tab === "system" && <System />}
      </div>
    </div>
  );
}
