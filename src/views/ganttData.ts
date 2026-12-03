import type { GanttChartDataPoint } from "@fluentui/react-charts";
import type { Flight } from "../../server/db";
import { MIN, TASKS, taskState } from "../logic.ts";
import { hhmm } from "./util.ts";

export function buildGanttData(f: Pick<Flight, "on_block" | "eta" | "milestones">, now: number): GanttChartDataPoint[] {
  const base = f.on_block ?? f.eta;
  const labels: Record<string, string> = { pending: "Planned", running: "In progress", done: "Done", late: "Late" };
  const data: GanttChartDataPoint[] = [];
  for (const task of TASKS) {
    const milestone = f.milestones[task.key];
    const status = taskState(task, f.on_block, now, milestone);
    const planStart = base + task.start * MIN;
    const planEnd = base + task.end * MIN;
    const name = `${task.label} · ${task.team}`;
    data.push({ y: `${name} · plan · ${labels[status]}`, x: { start: new Date(planStart), end: new Date(planEnd) }, legend: "Plan", color: "var(--colorNeutralForeground3)", yAxisCalloutData: `${name} · ${labels[status]}`, xAxisCalloutData: `${hhmm(planStart)}–${hhmm(planEnd)}` });
    const actualStart = milestone?.started_at;
    const actualEnd = milestone?.finished_at ?? (actualStart != null ? now : null);
    if (actualStart != null && actualEnd != null && actualEnd > actualStart) {
      const actualLabel = `${name} · actual`;
      const onTimeEnd = Math.min(actualEnd, planEnd);
      if (onTimeEnd > actualStart) data.push({ y: actualLabel, x: { start: new Date(actualStart), end: new Date(onTimeEnd) }, legend: "Actual", color: "var(--colorBrandBackground)", xAxisCalloutData: `${hhmm(actualStart)}–${hhmm(onTimeEnd)}` });
      if (actualEnd > planEnd) {
        const overStart = Math.max(actualStart, planEnd);
        data.push({ y: actualLabel, x: { start: new Date(overStart), end: new Date(actualEnd) }, legend: "Over plan", color: "var(--colorPaletteRedForeground1)", xAxisCalloutData: `${hhmm(overStart)}–${hhmm(actualEnd)}` });
      }
    }
  }
  return data;
}
