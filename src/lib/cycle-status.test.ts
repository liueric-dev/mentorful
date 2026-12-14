// Run with `npm test` (Node's built-in test runner; no packages needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import { cycleStatus, type StatusLog, type StatusPairing } from "./cycle-status.ts";

const ME = "priya";
const CYCLE = "fall-2025";

// The demo seed: Priya hosts Jack (...0101) and visits Grace (...0102); Grace wrote the one submitted record.
const HOSTS: StatusPairing = { id: "p0101", host_id: ME, visitor_id: "jack", status: "approved", cycle_id: CYCLE };
const VISITS: StatusPairing = { id: "p0102", host_id: "grace", visitor_id: ME, status: "approved", cycle_id: CYCLE };
const GRACE_LOG: StatusLog = { pairing_id: "p0102", cycle_id: CYCLE, logged_by: "grace", status: "submitted" };

const status = (pairings: StatusPairing[], logs: StatusLog[]) =>
  cycleStatus({ meId: ME, cycleId: CYCLE, pairings, logs });

test("the demo teacher's seed state: visited, not hosted, no debrief", () => {
  assert.deepEqual(status([HOSTS, VISITS], [GRACE_LOG]), {
    paired: true,
    hosted: false,
    visited: true,
    debrief: false,
    complete: false,
  });
});

test("a draft counts for nothing", () => {
  const draft: StatusLog = { pairing_id: "p0101", cycle_id: CYCLE, logged_by: ME, status: "draft" };
  const s = status([HOSTS], [draft]);
  assert.equal(s.hosted, false);
  assert.equal(s.debrief, false);
});

test("the partner's submitted record on the pairing I host: hosted, but not my debrief", () => {
  const log: StatusLog = { pairing_id: "p0101", cycle_id: CYCLE, logged_by: "jack", status: "submitted" };
  const s = status([HOSTS], [log]);
  assert.equal(s.hosted, true);
  assert.equal(s.debrief, false);
});

test("my own submitted record on the pairing I visit: visited and debrief", () => {
  const log: StatusLog = { pairing_id: "p0102", cycle_id: CYCLE, logged_by: ME, status: "submitted" };
  const s = status([VISITS], [log]);
  assert.equal(s.visited, true);
  assert.equal(s.debrief, true);
  assert.equal(s.hosted, false);
});

test("all three done", () => {
  const mine: StatusLog = { pairing_id: "p0101", cycle_id: CYCLE, logged_by: ME, status: "submitted" };
  assert.deepEqual(status([HOSTS, VISITS], [GRACE_LOG, mine]), {
    paired: true,
    hosted: true,
    visited: true,
    debrief: true,
    complete: true,
  });
});

test("a pairing and record of another cycle are ignored", () => {
  const old: StatusPairing = { id: "old", host_id: ME, visitor_id: "jack", status: "approved", cycle_id: "spring" };
  const log: StatusLog = { pairing_id: "old", cycle_id: "spring", logged_by: ME, status: "submitted" };
  assert.deepEqual(status([old], [log]), {
    paired: false,
    hosted: false,
    visited: false,
    debrief: false,
    complete: false,
  });
});

test("a pending or rejected pairing counts for nothing", () => {
  const pending: StatusPairing = { ...HOSTS, status: "pending" };
  const rejected: StatusPairing = { ...VISITS, status: "rejected" };
  const s = status([pending, rejected], [GRACE_LOG]);
  assert.equal(s.paired, false);
  assert.equal(s.visited, false);
  assert.equal(s.hosted, false);
});

test("a record on someone else's pairing doesn't tick hosted or visited", () => {
  const theirs: StatusLog = { pairing_id: "elsewhere", cycle_id: CYCLE, logged_by: "grace", status: "submitted" };
  const s = status([HOSTS, VISITS], [theirs]);
  assert.equal(s.hosted, false);
  assert.equal(s.visited, false);
});

test("no pairings: not paired, nothing ticked", () => {
  assert.deepEqual(status([], []), {
    paired: false,
    hosted: false,
    visited: false,
    debrief: false,
    complete: false,
  });
});
