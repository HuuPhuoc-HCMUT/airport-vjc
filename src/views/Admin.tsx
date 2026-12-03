import { Badge, Card, Spinner, Switch } from "@fluentui/react-components";
import { PersonAdd20Regular } from "@fluentui/react-icons";
import { ErrorNotice } from "./widgets";
import { Field, Input } from "@fluentui/react-components";
import { Table, TableHeader, TableBody, TableRow, TableHeaderCell, TableCell } from "@fluentui/react-components";
import { Button, Select } from "@fluentui/react-components";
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
      <Card className="card">
        <h2>Add account</h2>
        <form className="form one" onSubmit={add}>
          <Field label="Username"><Input autoComplete="off" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></Field>
          <Field label="Password"><Input type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
          <Field label="Type">
            <Select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as "admin" | "staff" })}>
              <option value="staff">Airport staff</option><option value="admin">Admin</option>
            </Select>
          </Field>
          {form.kind === "staff" && (
            <Field label="Role"><Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>{ROLES.map((r) => <option key={r}>{r}</option>)}</Select></Field>
          )}
          {err && <ErrorNotice>{err}</ErrorNotice>}
          <Button type="submit" appearance="primary" className="primary" icon={<PersonAdd20Regular />} disabled={!form.username || !form.password}>Create account</Button>
        </form>
      </Card>
      <Card className="card">
        <h2>Accounts ({users.length})</h2>
        <div className="scroll" role="region" aria-label="Accounts table; scroll horizontally for more columns" tabIndex={0}>
          <Table className="accounts-table" aria-label="Accounts">
            <TableHeader><TableRow><TableHeaderCell>Username</TableHeaderCell><TableHeaderCell>Type</TableHeaderCell><TableHeaderCell>Role</TableHeaderCell><TableHeaderCell>Status</TableHeaderCell><TableHeaderCell>Created</TableHeaderCell><TableHeaderCell>Last sign-in</TableHeaderCell><TableHeaderCell>Access</TableHeaderCell></TableRow></TableHeader>
            <TableBody>
              {users.map((u) => (
                <TableRow key={u.id} className={u.active ? "" : "off"}>
                  <TableCell><b>{u.username}</b></TableCell><TableCell>{u.kind}</TableCell><TableCell>{u.role ?? "—"}</TableCell>
                  <TableCell><Badge appearance="tint" color={u.active ? "success" : "subtle"}>{u.active ? "Active" : "Disabled"}</Badge></TableCell>
                  <TableCell>{when(u.created_at)}{u.created_by ? ` by ${u.created_by}` : ""}</TableCell><TableCell>{when(u.last_login)}</TableCell>
                  <TableCell><Switch checked={u.active} aria-label={`Account access for ${u.username}`} onChange={() => toggle(u)} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </Card>
    </div>
  );
}

function Audit() {
  const [rows, setRows] = useState<AuditEntry[]>([]);
  const [filter, setFilter] = useState("");
  useEffect(() => { const load = () => api.audit(300).then(setRows).catch(() => {}); load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, []);
  const actions = [...new Set(rows.map((r) => r.action))].sort();
  return (
    <Card className="card">
      <div className="toolbar">
        <Select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter by action">
          <option value="">All actions</option>{actions.map((a) => <option key={a}>{a}</option>)}
        </Select>
      </div>
      <Table>
        <TableHeader><TableRow><TableHeaderCell>Time</TableHeaderCell><TableHeaderCell>Actor</TableHeaderCell><TableHeaderCell>Action</TableHeaderCell><TableHeaderCell>Detail</TableHeaderCell></TableRow></TableHeader>
        <TableBody>{rows.filter((r) => !filter || r.action === filter).map((a) => <TableRow key={a.id}><TableCell>{when(a.at)}</TableCell><TableCell>{a.actor}</TableCell><TableCell>{a.action}</TableCell><TableCell>{a.detail}</TableCell></TableRow>)}</TableBody>
      </Table>
    </Card>
  );
}

function System() {
  const [s, setS] = useState<Record<string, number | string> | null>(null);
  useEffect(() => { api.stats().then(setS).catch(() => {}); }, []);
  if (!s) return <Spinner label="Loading system overview" />;
  const label = (k: string) => k.replace(/_/g, " ");
  return <section className="stats" aria-label="System overview">{Object.entries(s).map(([k, v]) => <Card key={k} appearance="filled-alternative"><small>{label(k)}</small><b>{v}</b></Card>)}</section>;
}

export default function Admin() {
  const [tab, setTab] = useState<Tab>("accounts");
  return (
    <div className="admin occ">
      <Rail id="admin" value={tab} onPick={setTab} items={[["accounts", "Accounts"], ["audit", "Audit trail"], ["system", "System"]]} />
      <div className="body" id="admin-panel" role="tabpanel" aria-labelledby={`admin-tab-${tab}`} tabIndex={0}>
        {tab === "accounts" && <Accounts />}
        {tab === "audit" && <Audit />}
        {tab === "system" && <System />}
      </div>
    </div>
  );
}
