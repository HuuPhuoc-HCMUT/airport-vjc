import { test } from "node:test";
import assert from "node:assert/strict";
import { validateTobtApproval } from "./tobtGuard.ts";

test("TOBT approval rejects stale predicted and current values", () => {
  assert.doesNotThrow(() => validateTobtApproval(100, 200, 200, 100));
  assert.doesNotThrow(() => validateTobtApproval(100, 200));
  assert.throws(() => validateTobtApproval(100, 201, 200, 100), /prediction/);
  assert.throws(() => validateTobtApproval(101, 200, 200, 100), /Current TOBT/);
  assert.throws(() => validateTobtApproval(100, 200, NaN, 100), /prediction/);
});
