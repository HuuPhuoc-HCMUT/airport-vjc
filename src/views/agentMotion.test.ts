import { test } from "node:test";
import assert from "node:assert/strict";
import { cursorPoint, cursorTravelDuration, verticalScrollOffset } from "./agentMotion.ts";

test("agent cursor follows a bounded curved path with exact endpoints and gentle acceleration", () => {
  const start = { x: 40, y: 60 };
  const end = { x: 640, y: 360 };
  assert.deepEqual(cursorPoint(start, end, -1), start);
  assert.deepEqual(cursorPoint(start, end, 2), end);
  assert.deepEqual(cursorPoint(start, start, 0.5), start);
  const middle = cursorPoint(start, end, 0.5);
  assert.notEqual(middle.y, (start.y + end.y) / 2);
  assert.ok(Math.hypot(cursorPoint(start, end, 0.1).x - start.x, cursorPoint(start, end, 0.1).y - start.y) < 30);
  assert.ok(cursorTravelDuration(start, end, 40) > cursorTravelDuration(start, { x: 100, y: 80 }, 40));
  assert.ok(cursorTravelDuration(start, end, 20) > cursorTravelDuration(start, end, 200));
  assert.ok(Number.isFinite(cursorTravelDuration(start, end, 0)));
});

test("agent scrolls only when the target is outside the safe viewport", () => {
  assert.equal(verticalScrollOffset(100, 200, 800), 0);
  assert.equal(verticalScrollOffset(20, 80, 800), -44);
  assert.equal(verticalScrollOffset(740, 780, 800), 44);
  assert.equal(verticalScrollOffset(100, 1000, 800), 36);
  assert.equal(verticalScrollOffset(10, 20, 120), -20);
});

test("agent resolves flight numbers exactly and leaves duplicates for the user", async () => {
  const { mentionedFlight, matchFlights } = await import("./agentMotion.ts");
  assert.equal(mentionedFlight("Kiểm tra VJ 8044 nhé"), "vj8044");
  assert.equal(mentionedFlight("kiểm tra chuyến"), null);
  const flights = [{ flight_no: "VJ8044" }, { flight_no: "VJ 8044" }, { flight_no: "VJ80445" }];
  assert.equal(matchFlights(flights, "vj8044").length, 2);
  assert.equal(matchFlights(flights, "vj9999").length, 0);
});
