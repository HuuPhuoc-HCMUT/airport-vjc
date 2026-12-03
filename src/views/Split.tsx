import { Accordion, AccordionHeader, AccordionItem, AccordionPanel, Badge, Card as FluentCard, Input, List, ListItem } from "@fluentui/react-components";
import { Button, ToggleButton, Tooltip } from "@fluentui/react-components";
import { useEffect, useState, type ReactNode } from "react";
import type { Flight } from "../../server/db";
import { BackIcon } from "../icons";
import { arrow, fno, hhmm } from "./util";

export type Card = { sub: string; pill?: { text: string; tone: "ok" | "bad" | "warn" }; chip?: { text: string; time: number }; group?: string };

// Shared master-detail layout: searchable flight cards on the left (optionally in groups), the picked flight's work on the right.
// On a phone the list is the first screen and picking a flight replaces it with the detail (back arrow returns).
export default function Split({ title, items, id, onPick, card, groups, now, tools, note, children, search, onSearchChange }: {
  title: string; items: Flight[]; id: number | null; onPick: (id: number | null) => void; card: (f: Flight) => Card;
  groups?: string[]; now: number; tools?: ReactNode; note?: ReactNode; children: ReactNode; search?: string; onSearchChange?: (value: string) => void;
}) {
  const [localSearch, setLocalSearch] = useState("");
  const q = search ?? localSearch;
  const setQ = onSearchChange ?? setLocalSearch;
  const [shut, setShut] = useState<Set<string>>(new Set());
  useEffect(() => { if (search) setShut(new Set()); }, [search]);
  const term = q.trim().toLowerCase();
  const shown = term ? items.filter((f) => [f.flight_no, f.route, f.reg, f.stand].some((v) => v.toLowerCase().includes(term))) : items;
  // Desktop never shows an empty detail pane: the first flight is picked. On a phone the list stays the first screen.
  useEffect(() => {
    if (id == null && shown.length && matchMedia("(min-width: 801px)").matches) onPick(shown[0].id);
  }, [id, shown, onPick]);

  const row = (f: Flight) => {
    const c = card(f);
    return (
      <ListItem key={f.id}><ToggleButton appearance="subtle" checked={f.id === id} data-tour="flight" data-agent-flight={f.id} className="flt" onClick={() => onPick(f.id)}>
        <Badge appearance="tint" color="informative">{f.flight_no.replace(/\D/g, "")}</Badge>
        <span className="main"><b>{fno(f)} · {arrow(f.route)}</b><small>Stand {f.stand} · {f.ac_type} · {c.sub}</small></span>
        {c.pill && <Badge appearance="tint" color={c.pill.tone === "ok" ? "success" : c.pill.tone === "bad" ? "danger" : "warning"}>{c.pill.text}</Badge>}
        {c.chip && <Badge className="flight-milestone" appearance="outline">{c.chip.text} · {hhmm(c.chip.time)}</Badge>}
      </ToggleButton></ListItem>
    );
  };
  return (
    <div className={`split ${id != null ? "picked" : ""}`}>
      <FluentCard className="flights" role="region" aria-label={title}>
        <div className="bar">
          <Input type="search" aria-label="Search flights" placeholder="Search turnarounds" value={q} onChange={(e) => setQ(e.target.value)} />
          {tools}
        </div>
        <h2>{title}</h2>
        {note && <small className="note">{note}</small>}
        <div className="list">
          {groups ? (
            <Accordion multiple collapsible openItems={groups.filter((g) => !shut.has(g))}
              onToggle={(_, data) => setShut(new Set(groups.filter((g) => !data.openItems.includes(g))))}>
              {groups.map((g) => {
                const rows = shown.filter((f) => (card(f).group ?? "") === g);
                return rows.length ? <AccordionItem key={g} value={g}>
                  <AccordionHeader>{g} ({rows.length})</AccordionHeader>
                  <AccordionPanel><List aria-label={g}>{rows.map(row)}</List></AccordionPanel>
                </AccordionItem> : null;
              })}
            </Accordion>
          ) : <List aria-label={title}>{shown.filter((f) => (card(f).group ?? "") === "").map(row)}</List>}
          {shown.length === 0 && <p className="hint">{items.length ? "No flights match." : "No flights."}</p>}
        </div>
        <footer>{items.length} items · Updated {hhmm(now)}</footer>
      </FluentCard>
      <section className="detail">
        {id == null ? <p className="hint">Select a flight.</p> : (
          <>
            <Tooltip content="Back to flights" relationship="label"><Button appearance="subtle" className="back" icon={<BackIcon />} onClick={() => onPick(null)} aria-label="Back to flights" /></Tooltip>
            {children}
          </>
        )}
      </section>
    </div>
  );
}
