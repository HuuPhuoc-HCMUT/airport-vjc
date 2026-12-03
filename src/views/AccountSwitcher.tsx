import { useEffect, useState, type FormEvent } from "react";
import {
  Button, Dialog, DialogActions, DialogBody, DialogContent, DialogSurface, DialogTitle,
  Field, Input, Menu, MenuItem, MenuList, MenuPopover, MenuTrigger, Select, ToolbarButton, Tooltip,
} from "@fluentui/react-components";
import { ArrowSwap20Regular } from "@fluentui/react-icons";
import type { SessionUser } from "../../server/session";
import { activateSession, addSession, rememberCurrent, savedAccounts } from "../api";
import { ErrorNotice } from "./widgets";
import { errText } from "./util";

export default function AccountSwitcher({ user, onSwitch }: { user: SessionUser; onSwitch: (user: SessionUser) => void }) {
  const [accounts, setAccounts] = useState(savedAccounts);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<"admin" | "staff">("staff");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { rememberCurrent(user); setAccounts(savedAccounts()); }, [user]);

  async function switchTo(id: number) {
    if (busy || id === user.id) return;
    setBusy(true); setError("");
    try { const next = await activateSession(id); setAccounts(savedAccounts()); onSwitch(next); }
    catch (e) { setAccounts(savedAccounts()); setError(errText(e)); setOpen(true); }
    finally { setBusy(false); }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    try {
      const result = await addSession(kind, username.trim().toLowerCase(), password);
      if (!result.ok) { setError(result.message); setPassword(""); return; }
      const next = await activateSession(result.user.id);
      setAccounts(savedAccounts()); setPassword(""); setUsername(""); setOpen(false); onSwitch(next);
    } catch (e) { setError(errText(e)); }
    finally { setBusy(false); }
  }

  return <>
    <Menu onOpenChange={(_, data) => { if (data.open) setAccounts(savedAccounts()); }}>
      <MenuTrigger disableButtonEnhancement><Tooltip content="Switch account" relationship="label"><ToolbarButton icon={<ArrowSwap20Regular />} aria-label="Switch account" disabled={busy} /></Tooltip></MenuTrigger>
      <MenuPopover><MenuList>
        {accounts.map((account) => <MenuItem key={account.id} onClick={() => switchTo(account.id)} disabled={busy || account.id === user.id}>
          {account.username} · {account.kind === "admin" ? "Admin" : account.role}{account.id === user.id ? " (current)" : ""}
        </MenuItem>)}
        <MenuItem onClick={() => { setError(""); setOpen(true); }}>Add account…</MenuItem>
      </MenuList></MenuPopover>
    </Menu>
    <Dialog open={open} onOpenChange={(_, data) => { if (!busy) { setOpen(data.open); if (!data.open) { setPassword(""); setError(""); } } }}>
      <DialogSurface><form onSubmit={submit}><DialogBody>
        <DialogTitle>Add account</DialogTitle>
        <DialogContent className="account-fields">
          <p>Sign in once to switch between accounts in this tab.</p>
          <Field label="Account type"><Select value={kind} onChange={(e) => setKind(e.target.value as "admin" | "staff")}><option value="staff">Airport staff</option><option value="admin">Admin</option></Select></Field>
          <Field label="Username"><Input autoComplete="username" value={username} onChange={(_, data) => setUsername(data.value)} /></Field>
          <Field label="Password"><Input type="password" autoComplete="current-password" value={password} onChange={(_, data) => setPassword(data.value)} /></Field>
          {error && <ErrorNotice>{error}</ErrorNotice>}
        </DialogContent>
        <DialogActions><Button type="button" onClick={() => { setOpen(false); setPassword(""); setError(""); }} disabled={busy}>Cancel</Button><Button appearance="primary" type="submit" disabled={busy || !username.trim() || !password}>Sign in and switch</Button></DialogActions>
      </DialogBody></form></DialogSurface>
    </Dialog>
  </>;
}
