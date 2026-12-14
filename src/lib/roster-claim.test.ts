// Run with `npm test` (Node's built-in test runner; no packages needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import { destinationAfterClaim, ROSTER_AMBIGUOUS_PATH } from "./roster-claim.ts";

const NEXT = "/report?x=1";

function recorder() {
  const calls: unknown[][] = [];
  return { calls, log: (...args: unknown[]) => void calls.push(args) };
}

test("linked, claimed and none continue to next without logging", async () => {
  for (const outcome of ["linked", "claimed", "none"]) {
    const r = recorder();
    const dest = await destinationAfterClaim(async () => ({ data: outcome, error: null }), NEXT, r.log);
    assert.equal(dest, NEXT, outcome);
    assert.equal(r.calls.length, 0, outcome);
  }
});

test("ambiguous goes to the dashboard notice instead of next", async () => {
  const r = recorder();
  const dest = await destinationAfterClaim(async () => ({ data: "ambiguous", error: null }), NEXT, r.log);
  assert.equal(dest, ROSTER_AMBIGUOUS_PATH);
  assert.equal(dest, "/dashboard?notice=roster-ambiguous");
  assert.equal(r.calls.length, 0);
});

test("an API error (PGRST202 before the schema cache reloads) is logged and sign-in continues", async () => {
  const r = recorder();
  const dest = await destinationAfterClaim(
    async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function" } }),
    NEXT,
    r.log
  );
  assert.equal(dest, NEXT);
  assert.equal(r.calls.length, 1);
  assert.ok(r.calls[0].includes("PGRST202"));
});

test("a thrown error is logged and sign-in continues", async () => {
  const r = recorder();
  const dest = await destinationAfterClaim(
    () => Promise.reject(new Error("fetch failed")),
    NEXT,
    r.log
  );
  assert.equal(dest, NEXT);
  assert.equal(r.calls.length, 1);
});

test("an unexpected result continues to next and is logged", async () => {
  const r = recorder();
  const dest = await destinationAfterClaim(async () => ({ data: 42, error: null }), NEXT, r.log);
  assert.equal(dest, NEXT);
  assert.equal(r.calls.length, 1);
});
