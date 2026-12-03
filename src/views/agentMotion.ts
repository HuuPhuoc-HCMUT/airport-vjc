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
