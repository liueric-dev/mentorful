// Run with `npm test` (Node's built-in test runner; no packages needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import { runFreezeCron, type FreezeCall } from "./cron-freeze.ts";

const SECRET = "s3cret-value-long-enough-0123456789";
const quiet = { log: () => {}, error: () => {} };

function recorder(result: Awaited<ReturnType<FreezeCall>>) {
  const calls = { made: 0, built: 0 };
  const freeze = () => {
    calls.built += 1;
    return (() => {
      calls.made += 1;
      return Promise.resolve(result);
    }) as FreezeCall;
  };
  return { calls, freeze };
}

test("refuses without the secret, and never reaches the database", async () => {
  const { calls, freeze } = recorder({ data: 1, error: null });
  for (const header of [null, "", "Bearer wrong", SECRET]) {
    const out = await runFreezeCron(header, SECRET, freeze, quiet);
    assert.deepEqual(out, { status: 401, body: { error: "unauthorized" } });
  }
  const unset = await runFreezeCron(`Bearer ${SECRET}`, undefined, freeze, quiet);
  assert.equal(unset.status, 401);
  assert.deepEqual(calls, { made: 0, built: 0 });
});

test("with the secret, freezes and returns the count", async () => {
  const { calls, freeze } = recorder({ data: 2, error: null });
  const logged: unknown[][] = [];
  const out = await runFreezeCron(`Bearer ${SECRET}`, SECRET, freeze, {
    log: (...a: unknown[]) => logged.push(a),
    error: () => {},
  });
  assert.deepEqual(out, { status: 200, body: { ok: true, frozen: 2 } });
  assert.equal(calls.made, 1);
  assert.deepEqual(logged, [["[freeze-cycle-counts] frozen", 2]]);
});

test("a database error is a 500 with its code only", async () => {
  const { freeze } = recorder({ data: null, error: { code: "42501", message: "permission denied" } });
  const out = await runFreezeCron(`Bearer ${SECRET}`, SECRET, freeze, quiet);
  assert.deepEqual(out, { status: 500, body: { error: "freeze failed", code: "42501" } });
});

test("no service key is a 500", async () => {
  const out = await runFreezeCron(`Bearer ${SECRET}`, SECRET, () => null, quiet);
  assert.deepEqual(out, { status: 500, body: { error: "misconfigured" } });
});
