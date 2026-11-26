export const hhmm = (ms: number) => new Date(ms).toTimeString().slice(0, 5);

// ms of "HH:MM" on the same calendar day as `ref`
export function hhmmOn(ref: number, v: string) {
  const d = new Date(ref);
  const [h, m] = v.split(":").map(Number);
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

export type ViewProps = { flights: import("../db").Flight[]; now: number; refresh: () => Promise<void> };
