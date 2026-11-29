import { MIN, TASKS, type FlightRow } from "../src/logic";
import { importFlights, listFlights, setOnBlock, startTask, finishTask } from "./db";

// minsToSta: arrival relative to now. elapsed: minutes since on-block (null = still inbound).
// ground: scheduled minutes from STA to STD (default 35).
// stuck: a task left unfinished so the late alert is visible in the demo.
const DEMO: { no: string; route: string; reg: string; stand: string; sta: number; elapsed: number | null; ground?: number; stuck?: string }[] = [
  { no: "VJ120", route: "SGN-HAN", reg: "VN-A601", stand: "12", sta: -14, elapsed: 12 },
  { no: "VJ322", route: "SGN-DAD", reg: "VN-A614", stand: "14", sta: -26, ground: 30, elapsed: 24, stuck: "refuel" },
  { no: "VJ156", route: "SGN-PQC", reg: "VN-A622", stand: "9", sta: -7, elapsed: 5 },
  { no: "VJ808", route: "SGN-CXR", reg: "VN-A630", stand: "11", sta: 8, elapsed: null },
  { no: "VJ210", route: "SGN-HPH", reg: "VN-A645", stand: "15", sta: 25, elapsed: null },
  { no: "VJ476", route: "SGN-VII", reg: "VN-A650", stand: "10", sta: 50, elapsed: null },
  { no: "VJ512", route: "SGN-UIH", reg: "VN-A662", stand: "13", sta: 80, elapsed: null },
  { no: "VJ630", route: "SGN-HUI", reg: "VN-A670", stand: "16", sta: 110, elapsed: null },
];

export async function seedDemo(now = Date.now()) {
  const rows: FlightRow[] = DEMO.map((d, i) => ({
    flight_no: d.no, route: d.route, reg: d.reg, ac_type: "A321", stand: d.stand,
    sta: now + d.sta * MIN, std: now + (d.sta + (d.ground ?? 35)) * MIN,
    pax_adult: 170 + i * 3, pax_child: 6 + i, pax_infant: i % 3, bags: 95 + i * 4,
  }));
  await importFlights(rows);
  const byNo = new Map((await listFlights()).map((f) => [f.flight_no, f]));
  for (const d of DEMO) {
    if (d.elapsed == null) continue;
    const f = byNo.get(d.no)!;
    const onBlock = now - d.elapsed * MIN;
    await setOnBlock(f, onBlock);
    for (const t of TASKS) {
      if (t.start > d.elapsed) continue;
      if (d.stuck === t.key) await startTask(f, t.key, onBlock + t.start * MIN);
      else if (t.end <= d.elapsed) await finishTask(f, t.key, onBlock + t.end * MIN);
      else await startTask(f, t.key, onBlock + t.start * MIN);
    }
  }
}
