// Scroll only enough to expose the target; avoid recentering the page at every step.
export function verticalScrollOffset(top: number, bottom: number, viewportHeight: number, margin = 64): number {
  const safeTop = Math.min(margin, viewportHeight / 4);
  const safeBottom = viewportHeight - safeTop;
  if (top < safeTop) return top - safeTop;
  if (bottom > safeBottom) return Math.min(bottom - safeBottom, top - safeTop);
  return 0;
}

export function mentionedFlight(text: string): string | null {
  return text.toLowerCase().match(/\bvj\s*\d+\b/)?.[0].replace(/\s/g, "") ?? null;
}
export function matchFlights<T extends { flight_no: string }>(flights: T[], number: string): T[] {
  return flights.filter((flight) => flight.flight_no.replace(/\s/g, "").toLowerCase() === number.toLowerCase());
}

export type CursorPoint = { x: number; y: number };

export function cursorTravelDuration(start: CursorPoint, end: CursorPoint, targetWidth: number): number {
  const distance = Math.hypot(end.x - start.x, end.y - start.y);
  return Math.round(Math.min(1100, Math.max(260, 180 + 180 * Math.log2(1 + distance / Math.max(12, targetWidth)))));
}

export function cursorPoint(start: CursorPoint, end: CursorPoint, progress: number): CursorPoint {
  const bounded = Math.max(0, Math.min(1, progress));
  const eased = bounded ** 3 * (bounded * (bounded * 6 - 15) + 10);
  const horizontal = end.x - start.x;
  const vertical = end.y - start.y;
  const distance = Math.hypot(horizontal, vertical);
  const bend = Math.min(70, distance * 0.14);
  const normalX = distance ? -vertical / distance : 0;
  const normalY = distance ? horizontal / distance : 0;
  const first = { x: start.x + horizontal * 0.28 + normalX * bend, y: start.y + vertical * 0.28 + normalY * bend };
  const second = { x: start.x + horizontal * 0.72 + normalX * bend * 0.45, y: start.y + vertical * 0.72 + normalY * bend * 0.45 };
  const remaining = 1 - eased;
  return {
    x: remaining ** 3 * start.x + 3 * remaining ** 2 * eased * first.x + 3 * remaining * eased ** 2 * second.x + eased ** 3 * end.x,
    y: remaining ** 3 * start.y + 3 * remaining ** 2 * eased * first.y + 3 * remaining * eased ** 2 * second.y + eased ** 3 * end.y,
  };
}
