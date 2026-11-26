import { useEffect, useState, type ReactNode } from "react";
import type { Flight } from "../db";
import { BackIcon } from "../icons";

// Shared master-detail layout: searchable flight list on the left, the picked flight's work on the right.
// On a phone the list is the first screen and picking a flight replaces it with the detail (back arrow returns).
export default function Split({ items, id, onPick, sub, tools, note, children }: {
  items: Flight[]; id: number | null; onPick: (id: number | null) => void;
  sub: (f: Flight) => string; tools?: ReactNode; note?: ReactNode; children: ReactNode;
}) {
  const [q, setQ] = useState("");
  const term = q.trim().toLowerCase();
  const shown = term ? items.filter((f) => [f.flight_no, f.route, f.reg, f.stand].some((v) => v.toLowerCase().includes(term))) : items;
  // Desktop never shows an empty detail pane: the first flight is picked. On a phone the list stays the first screen.
  useEffect(() => {
    if (id == null && shown.length && matchMedia("(min-width: 801px)").matches) onPick(shown[0].id);
  }, [id, shown, onPick]);
  return (
    <div className={`split ${id != null ? "picked" : ""}`}>
      <aside className="flights">
        <div className="bar">
          <input type="search" aria-label="Search flights" placeholder="Search flight, route, stand" value={q} onChange={(e) => setQ(e.target.value)} />
          {tools}
        </div>
        {note && <small>{note}</small>}
        <div className="list">
          {shown.map((f) => (
            <button key={f.id} className={`flt ${f.id === id ? "sel" : ""}`} onClick={() => onPick(f.id)}>
              <b>{f.flight_no}</b><span>{f.route}</span><small>Stand {f.stand}</small><small>{sub(f)}</small>
            </button>
          ))}
          {shown.length === 0 && <p className="hint">{items.length ? "No flights match." : "No flights."}</p>}
        </div>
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
