// Run with `npm test` (Node's built-in test runner; no packages needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEBRIEF_BEFORE_VISIT,
  MAX_PART_MINUTES,
  NO_TIMES,
  activityTimesFromForm,
  clockInputValue,
  clockMinutes,
  creditedMinutes,
  formatClock,
  formatHours,
  hasTimes,
  hoursFromMinutes,
  partBadDate,
  partBadTime,
  partFromForm,
  partIncomplete,
  partMinutes,
  partNotForward,
  partTooLong,
  timesOf,
} from "./activity-time.ts";

function form(fields: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

const full = {
  visit_date: "2025-10-16",
  visit_start: "09:35",
  visit_end: "10:15",
  debrief_date: "2025-10-17",
  debrief_start: "09:40",
  debrief_end: "10:15",
};

test("clockMinutes reads HH:MM and HH:MM:SS, and nothing else", () => {
  assert.equal(clockMinutes("09:35"), 575);
  assert.equal(clockMinutes("09:35:00"), 575);
  assert.equal(clockMinutes("00:00"), 0);
  assert.equal(clockMinutes("23:59"), 1439);
  for (const bad of ["24:00", "9:35", "09:60", "", "noon", null, undefined, 935]) {
    assert.equal(clockMinutes(bad), null, String(bad));
  }
});

test("partMinutes is the end minus the start", () => {
  assert.equal(partMinutes("09:35", "10:15"), 40);
  assert.equal(partMinutes("09:35:00", "10:15:00"), 40);
  assert.equal(partMinutes("10:00", "09:00"), -60);
  assert.equal(partMinutes(null, "10:00"), null);
});

test("partFromForm: all empty is no part; all three set is checked", () => {
  assert.deepEqual(partFromForm("visit", "", "", ""), { ok: true, value: null });
  assert.deepEqual(partFromForm("visit", undefined, null, " "), { ok: true, value: null });
  assert.deepEqual(partFromForm("visit", "2025-10-16", "09:35", "10:15"), {
    ok: true,
    value: { date: "2025-10-16", start: "09:35", end: "10:15" },
  });
  // Seconds are dropped (a time input may send them).
  assert.deepEqual(partFromForm("debrief", "2025-10-17", "09:40:00", "10:15:00"), {
    ok: true,
    value: { date: "2025-10-17", start: "09:40", end: "10:15" },
  });
});

test("partFromForm refuses what 043's CHECKs refuse", () => {
  assert.deepEqual(partFromForm("visit", "2025-10-16", "09:35", ""), { ok: false, error: partIncomplete("visit") });
  assert.deepEqual(partFromForm("debrief", "", "09:35", "10:00"), { ok: false, error: partIncomplete("debrief") });
  assert.deepEqual(partFromForm("visit", "2025-10-16", "10:00", "10:00"), { ok: false, error: partNotForward("visit") });
  assert.deepEqual(partFromForm("visit", "2025-10-16", "10:00", "09:59"), { ok: false, error: partNotForward("visit") });
  assert.deepEqual(partFromForm("debrief", "2025-10-16", "08:00", "12:01"), { ok: false, error: partTooLong("debrief") });
  assert.deepEqual(partFromForm("visit", "2025-02-30", "08:00", "09:00"), { ok: false, error: partBadDate("visit") });
  assert.deepEqual(partFromForm("visit", "2025-10-16", "8am", "09:00"), { ok: false, error: partBadTime("visit") });
  // Exactly 4 hours is allowed.
  assert.equal(partFromForm("visit", "2025-10-16", "08:00", "12:00").ok, true);
  assert.equal(MAX_PART_MINUTES, 240);
});

test("the messages read as the form shows them", () => {
  assert.equal(partIncomplete("visit"), "Give the visit's date, start and end, or leave all three empty.");
  assert.equal(partNotForward("debrief"), "The debrief has to end after it starts.");
  assert.equal(partTooLong("visit"), "A visit can be at most 4 hours.");
  assert.equal(DEBRIEF_BEFORE_VISIT, "The debrief can't be before the visit.");
});

test("activityTimesFromForm: nothing, one part, both", () => {
  assert.deepEqual(activityTimesFromForm(form({})), { ok: true, times: NO_TIMES });
  assert.deepEqual(activityTimesFromForm(form(full)), { ok: true, times: full });
  const visitOnly = activityTimesFromForm(
    form({ visit_date: "2025-10-16", visit_start: "09:35", visit_end: "10:15" })
  );
  assert.deepEqual(visitOnly, {
    ok: true,
    times: { ...NO_TIMES, visit_date: "2025-10-16", visit_start: "09:35", visit_end: "10:15" },
  });
});

test("activityTimesFromForm: a debrief can't be dated before its visit (dates only)", () => {
  assert.deepEqual(activityTimesFromForm(form({ ...full, debrief_date: "2025-10-15" })), {
    ok: false,
    error: DEBRIEF_BEFORE_VISIT,
  });
  // The same day is fine, even with the debrief's clock time before the visit's.
  assert.equal(activityTimesFromForm(form({ ...full, debrief_date: "2025-10-16", debrief_start: "08:00", debrief_end: "08:30" })).ok, true);
  // The first bad part is reported.
  assert.deepEqual(activityTimesFromForm(form({ ...full, visit_end: "" })), { ok: false, error: partIncomplete("visit") });
});

test("creditedMinutes: the visitor gets the visit and the debrief, the host the debrief only (H5)", () => {
  const stored = { ...full, visit_start: "09:35:00", visit_end: "10:15:00", debrief_start: "09:40:00", debrief_end: "10:15:00" };
  assert.equal(creditedMinutes(stored, "visitor"), 75);
  assert.equal(creditedMinutes(stored, "host"), 35);
  const visitOnly = { ...NO_TIMES, visit_date: "2025-10-16", visit_start: "09:00", visit_end: "09:50" };
  assert.equal(creditedMinutes(visitOnly, "visitor"), 50);
  assert.equal(creditedMinutes(visitOnly, "host"), 0);
  assert.equal(creditedMinutes(NO_TIMES, "visitor"), null);
  assert.equal(creditedMinutes(null, "host"), null);
  assert.equal(hasTimes(NO_TIMES), false);
  assert.equal(hasTimes(visitOnly), true);
});

test("hours to one decimal, rounding half up as Postgres does", () => {
  assert.equal(hoursFromMinutes(75), 1.3); // 1.25
  assert.equal(hoursFromMinutes(90), 1.5);
  assert.equal(hoursFromMinutes(2085), 34.8); // the demo's Fall 2024 (043)
  assert.equal(hoursFromMinutes(2995), 49.9);
  assert.equal(hoursFromMinutes(3885), 64.8);
  assert.equal(hoursFromMinutes(3), 0.1); // 0.05
  assert.equal(formatHours(75), "1.3");
  assert.equal(formatHours(120), "2");
  assert.equal(formatHours(0), "0");
});

test("clock times for display and for a time input", () => {
  assert.equal(formatClock("09:35:00"), "9:35 AM");
  assert.equal(formatClock("12:05"), "12:05 PM");
  assert.equal(formatClock("00:10"), "12:10 AM");
  assert.equal(formatClock("15:30:00"), "3:30 PM");
  assert.equal(formatClock(null), "");
  assert.equal(clockInputValue("09:35:00"), "09:35");
  assert.equal(clockInputValue(null), "");
});

test("timesOf reads a stored row and ignores anything else", () => {
  assert.deepEqual(timesOf({ ...full, log_id: "x" }), full);
  assert.deepEqual(timesOf({ visit_date: 3 }), NO_TIMES);
  assert.equal(timesOf(null), null);
  assert.equal(timesOf("row"), null);
});
