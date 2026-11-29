import { test } from "node:test";
import assert from "node:assert/strict";
import { toNamed, validDbName } from "./util.ts";

test("toNamed turns $n into @Pn, including two digits and repeats", () => {
  assert.equal(toNamed("SELECT $1, $2 WHERE a = $1"), "SELECT @P1, @P2 WHERE a = @P1");
  assert.equal(toNamed("VALUES ($12)"), "VALUES (@P12)");
  assert.equal(toNamed("SELECT '$' + x"), "SELECT '$' + x");
});

test("validDbName allows plain identifiers only", () => {
  assert.ok(validDbName("turnsync"));
  assert.ok(!validDbName("a]; DROP DATABASE x; --"));
  assert.ok(!validDbName(""));
});
