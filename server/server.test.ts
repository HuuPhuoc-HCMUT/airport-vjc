import { test } from "node:test";
import assert from "node:assert/strict";
import { validDbName } from "./util.ts";

test("validDbName allows plain identifiers only", () => {
  assert.ok(validDbName("turnsync"));
  assert.ok(!validDbName("a]; DROP DATABASE x; --"));
  assert.ok(!validDbName(""));
});
