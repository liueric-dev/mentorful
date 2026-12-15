// Run with `npm test`. The leadership page's cycle phase (C13, D9; task 47): which cycle tile is Now, from dates
// first and status only where a date is missing, the 42-day window's edges, and the demo's fixed today (M8).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PHASE_WINDOW_DAYS, cyclePhase, daysBetween, isRunning, leadToday, type PhaseCycle } from "./cycle-phase.ts";
import { DEMO_SCHOOL_ID, DEMO_TODAY } from "./demo.ts";

const cyc = (id: string, starts_at: string | null, ends_at: string | null, status: string | null = "active"): PhaseCycle => ({
  id,
  name: id,
  status,
  starts_at,
  ends_at,
});

// The demo school's three cycles, as live has them (Fall 2025's status still says active).
const FALL24 = cyc("fall24", "2024-09-03", "2024-12-20", "complete");
const SPRING25 = cyc("spring25", "2025-01-21", "2025-05-30", "complete");
const FALL25 = cyc("fall25", "2025-09-01", "2025-12-20", "active");

test("leadToday: the demo school reads DEMO_TODAY, any other school the UTC date", () => {
  const now = new Date("2026-12-14T23:30:00Z");
  assert.equal(DEMO_TODAY, "2025-12-22");
  assert.equal(leadToday(DEMO_SCHOOL_ID, now), "2025-12-22");
  assert.equal(leadToday("e7000000-0000-4000-8000-000000000001", now), "2026-12-14");
  assert.equal(leadToday(null, now), "2026-12-14");
});

test("daysBetween counts whole UTC days", () => {
  assert.equal(daysBetween("2025-12-20", "2025-12-22"), 2);
  assert.equal(daysBetween("2025-12-22", "2025-12-20"), -2);
  assert.equal(daysBetween("2025-02-28", "2025-03-01"), 1);
});

test("the demo on Dec 22, 2025: Fall 2025 ended two days ago, so tile 3 is Now", () => {
  const p = cyclePhase([FALL24, SPRING25, FALL25], "2025-12-22");
  assert.equal(p.nowTile, 3);
  assert.equal(p.running, null);
  assert.deepEqual(p.ended.map((c) => c.id), ["fall25", "spring25", "fall24"]);
  assert.equal(p.latestEnded?.id, "fall25");
  assert.equal(p.next, null);
  assert.equal(p.paceCycle?.id, "fall25");
  assert.equal(p.pairsCycle?.id, "fall25");
});

test("no cycles: tile 1 is Now and nothing is picked", () => {
  const p = cyclePhase([], "2025-12-22");
  assert.equal(p.nowTile, 1);
  assert.equal(p.paceCycle, null);
  assert.equal(p.pairsCycle, null);
  assert.deepEqual(p.ended, []);
});

test("a cycle running today: tile 2, including its first and last day; a stale `complete` never runs", () => {
  for (const today of ["2025-09-01", "2025-10-15", "2025-12-20"]) {
    const p = cyclePhase([FALL24, SPRING25, FALL25], today);
    assert.equal(p.nowTile, 2, today);
    assert.equal(p.running?.id, "fall25");
    assert.equal(p.paceCycle?.id, "fall25");
  }
  assert.equal(isRunning(cyc("x", "2025-09-01", "2025-12-20", "complete"), "2025-10-01"), false);
  // An `upcoming` cycle whose dates contain today runs: dates first.
  assert.equal(isRunning(cyc("x", "2025-09-01", "2025-12-20", "upcoming"), "2025-10-01"), true);
});

test("the 42-day window: tile 3 on day 42 after the end, tile 1 on day 43", () => {
  assert.equal(PHASE_WINDOW_DAYS, 42);
  // Dec 20 + 42 days = Jan 31.
  assert.equal(cyclePhase([FALL25], "2026-01-31").nowTile, 3);
  assert.equal(cyclePhase([FALL25], "2026-02-01").nowTile, 1);
  // Still the cycle tiles 2 and 3 report on.
  assert.equal(cyclePhase([FALL25], "2026-02-01").paceCycle?.id, "fall25");
});

test("planning: a later cycle is `next` and the one the lead plans pairs for", () => {
  const spring26 = cyc("spring26", "2026-01-12", "2026-05-29", "upcoming");
  const p = cyclePhase([FALL25, spring26], "2026-01-05");
  assert.equal(p.nowTile, 3); // Fall 2025 ended 16 days ago
  assert.equal(p.next?.id, "spring26");
  assert.equal(p.pairsCycle?.id, "spring26");
  assert.equal(p.paceCycle?.id, "fall25");

  const later = cyclePhase([FALL25, spring26], "2026-01-11");
  assert.equal(later.next?.id, "spring26");
  // Long after the last end with a next cycle: tile 1.
  const summer = cyc("fall26", "2026-09-01", "2026-12-18", "upcoming");
  const s = cyclePhase([FALL25, SPRING25, summer], "2026-07-01");
  assert.equal(s.nowTile, 1);
  assert.equal(s.next?.id, "fall26");
});

test("missing dates fall back to status", () => {
  // active with no dates runs.
  assert.equal(cyclePhase([cyc("a", null, null, "active")], "2025-12-22").nowTile, 2);
  // upcoming with no dates is planning.
  const up = cyclePhase([cyc("u", null, null, "upcoming")], "2025-12-22");
  assert.equal(up.nowTile, 1);
  assert.equal(up.running, null);
  // complete with no end date has ended, but there is no date to count 42 days from: tile 1.
  const done = cyclePhase([cyc("c", "2025-01-01", null, "complete")], "2025-12-22");
  assert.equal(done.latestEnded?.id, "c");
  assert.equal(done.nowTile, 1);
  // A complete cycle whose dates contain today counts as ended today: tile 3.
  const early = cyclePhase([cyc("e", "2025-09-01", "2025-12-31", "complete")], "2025-12-22");
  assert.equal(early.nowTile, 3);
  assert.equal(early.latestEnded?.id, "e");
  // active with a start and no end runs from its start.
  assert.equal(isRunning(cyc("s", "2025-09-01", null, "active"), "2025-08-31"), false);
  assert.equal(isRunning(cyc("s", "2025-09-01", null, "active"), "2025-09-01"), true);
});

test("two overlapping running cycles: the one ending later is the running one", () => {
  const a = cyc("a", "2025-09-01", "2025-12-20");
  const b = cyc("b", "2025-10-01", "2026-01-30");
  const p = cyclePhase([a, b], "2025-11-01");
  assert.equal(p.running?.id, "b");
  assert.equal(p.nowTile, 2);
});
