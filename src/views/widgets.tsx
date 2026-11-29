import type { ReactNode } from "react";

export const Kpi = ({ label, value, tone }: { label: string; value: ReactNode; tone?: "ok" | "warn" | "bad" }) => (
  <div className={`kpi ${tone ?? ""}`}><small>{label}</small><b>{value}</b></div>
);

// Used capacity against a limit: green, amber above 95 %, red over the limit.
export function Meter({ label, value, max, unit = "kg" }: { label: string; value: number; max: number; unit?: string }) {
  const pct = Number.isFinite(value) ? Math.min(100, (value / max) * 100) : 0;
  const tone = value > max ? "bad" : pct > 95 ? "warn" : "ok";
  return (
    <div className="meter">
      <div><span>{label}</span><b>{Number.isFinite(value) ? value : "—"} / {max} {unit}</b></div>
      <span className="track"><span className={`fill ${tone}`} style={{ width: `${pct}%` }} /></span>
    </div>
  );
}

// Left menu (a row of tabs on a phone) for screens with several sections.
export function Rail<T extends string>({ items, value, onPick }: { items: [T, string][]; value: T; onPick: (v: T) => void }) {
  return (
    <nav className="rail" role="tablist">
      {items.map(([k, label]) => (
        <button key={k} role="tab" aria-selected={k === value} className={k === value ? "on" : ""} onClick={() => onPick(k)}>{label}</button>
      ))}
    </nav>
  );
}
