import { useEffect, useState, type ReactNode } from "react";
import type { Flight } from "../../server/db";
import { BackIcon } from "../icons";
import { arrow, fno, hhmm } from "./util";

export type Card = { sub: string; pill?: { text: string; tone: "ok" | "bad" | "warn" }; chip?: { text: string; time: number }; group?: string };

// Shared master-detail layout: searchable flight cards on the left (optionally in groups), the picked flight's work on the right.
// On a phone the list is the first screen and picking a flight replaces it with the detail (back arrow returns).
export default function Split({ title, items, id, onPick, card, groups, now, tools, note, children }: {
  title: string; items: Flight[]; id: number | null; onPick: (id: number | null) => void; card: (f: Flight) => Card;
  groups?: string[]; now: number; tools?: ReactNode; note?: ReactNode; children: ReactNode;
}) {
  const [q, setQ] = useState("");
  const [shut, setShut] = useState<Set<string>>(new Set());
  const term = q.trim().toLowerCase();
  const shown = term ? items.filter((f) => [f.flight_no, f.route, f.reg, f.stand].some((v) => v.toLowerCase().includes(term))) : items;
  // Desktop never shows an empty detail pane: the first flight is picked. On a phone the list stays the first screen.
  useEffect(() => {
    if (id == null && shown.length && matchMedia("(min-width: 801px)").matches) onPick(shown[0].id);
  }, [id, shown, onPick]);

  const row = (f: Flight) => {
    const c = card(f);
    return (
      <button key={f.id} data-tour="flight" className={`flt ${f.id === id ? "sel" : ""} ${c.group === "At risk" ? "risk" : ""}`} onClick={() => onPick(f.id)}>
        <span className="badge">{f.flight_no.replace(/\D/g, "")}</span>
        <span className="main"><b>{fno(f)} · {arrow(f.route)}</b><small>Stand {f.stand} · {f.ac_type} · {c.sub}</small></span>
        {c.pill && <span className={`pill ${c.pill.tone}`}>{c.pill.text}</span>}
        {c.chip && <span className="chip"><span>{c.chip.text}</span><span>{hhmm(c.chip.time)}</span></span>}
      </button>
    );
  };
  const lists = groups ?? [""];
  return (
    <div className={`split ${id != null ? "picked" : ""}`}>
      <aside className="flights">
        <div className="bar">
          <input type="search" aria-label="Search flights" placeholder="Search turnarounds" value={q} onChange={(e) => setQ(e.target.value)} />
          {tools}
        </div>
        <h2>{title}</h2>
        {note && <small className="note">{note}</small>}
        <div className="list">
          {lists.map((g) => {
            const rows = shown.filter((f) => (card(f).group ?? "") === g);
            if (g && !rows.length) return null;
            return (
              <section key={g}>
                {g && <button className="grp" aria-expanded={!shut.has(g)} onClick={() => setShut((s) => { const n = new Set(s); if (!n.delete(g)) n.add(g); return n; })}>
                  <span>{shut.has(g) ? "›" : "⌄"} {g}</span><span>{rows.length}</span></button>}
                {!shut.has(g) && rows.map(row)}
              </section>
            );
          })}
          {shown.length === 0 && <p className="hint">{items.length ? "No flights match." : "No flights."}</p>}
        </div>
        <footer>{items.length} items · Updated {hhmm(now)}</footer>
      </aside>
      <section className="detail">
        {id == null ? <p className="hint">Select a flight.</p> : (
          <>
            <button className="icon back" onClick={() => onPick(null)} aria-label="Back to flights" title="Back to flights"><BackIcon /></button>
            {children}
          </>
        )}
      </section>
    </div>
  );
}
