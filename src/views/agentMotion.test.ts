import { test } from "node:test";
import assert from "node:assert/strict";
import { verticalScrollOffset } from "./agentMotion.ts";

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
