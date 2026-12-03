import { Card, MessageBar, MessageBarBody, ProgressBar, Tab, TabList } from "@fluentui/react-components";
import { useEffect, useState, type ReactNode } from "react";

export const ErrorNotice = ({ children }: { children: ReactNode }) => (
  <MessageBar intent="error" role="alert"><MessageBarBody>{children}</MessageBarBody></MessageBar>
);

export const Kpi = ({ label, value, tone }: { label: string; value: ReactNode; tone?: "ok" | "warn" | "bad" }) => (
  <Card className={`kpi ${tone ?? ""}`}><small>{label}</small><b>{value}</b></Card>
);

// Used capacity against a limit: green, amber above 95 %, red over the limit.
export function Meter({ label, value, max, unit = "kg" }: { label: string; value: number; max: number; unit?: string }) {
  const pct = Number.isFinite(value) ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  const tone = value > max ? "bad" : pct > 95 ? "warn" : "ok";
  return (
    <div className="meter">
      <div><span>{label}</span><b>{Number.isFinite(value) ? value : "—"} / {max} {unit}</b></div>
      <ProgressBar aria-label={`${label}: ${Number.isFinite(value) ? value : "unknown"} of ${max} ${unit}`} value={pct / 100} color={tone === "bad" ? "error" : tone === "warn" ? "warning" : "success"} />
    </div>
  );
}

// Left menu (a row of tabs on a phone) for screens with several sections.
export function Rail<T extends string>({ items, value, onPick, id }: { items: [T, string][]; value: T; onPick: (v: T) => void; id: string }) {
  const [compact, setCompact] = useState(() => matchMedia("(max-width: 800px)").matches);
  useEffect(() => {
    const media = matchMedia("(max-width: 800px)");
    const update = () => setCompact(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return (
    <TabList aria-label="Sections" className="rail" selectedValue={value} onTabSelect={(_, data) => onPick(data.value as T)} vertical={!compact}>
      {items.map(([k, label]) => (
        <Tab key={k} value={k} id={`${id}-tab-${k}`} aria-controls={`${id}-panel`}>{label}</Tab>
      ))}
    </TabList>
  );
}
