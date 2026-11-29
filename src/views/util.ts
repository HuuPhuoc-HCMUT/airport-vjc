import type { Flight } from "../../server/db";

export const hhmm = (ms: number) => new Date(ms).toTimeString().slice(0, 5);

// ms of "HH:MM" on the same calendar day as `ref`
export function hhmmOn(ref: number, v: string) {
  const d = new Date(ref);
  const [h, m] = v.split(":").map(Number);
  d.setHours(h, m, 0, 0);
  return d.getTime();
}

export type ViewProps = { flights: Flight[]; now: number; refresh: () => Promise<void> };

// "VJ132" + "SGN-HAN" → "VJ 132 · SGN → HAN"
export const fno = (f: { flight_no: string }) => f.flight_no.replace(/^([A-Z]{2})(\d)/, "$1 $2");
export const arrow = (route: string) => route.replace("-", " → ");
export const title = (f: Flight) => `${fno(f)} · ${arrow(f.route)}`;
export const initials = (s: string) => s.slice(0, 2).toUpperCase();
export const errText = (e: unknown) => String((e as Error)?.message ?? e);
