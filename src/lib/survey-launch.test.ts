// Run with `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  closeErrorMessage,
  closesAtFromDate,
  DEMO_CLOSE_NOTE,
  launchErrorMessage,
  nextWave,
  todayUtc,
} from "./survey-launch.ts";

const now = new Date("2026-12-14T15:00:00Z");

test("no close date is allowed", () => {
  assert.deepEqual(closesAtFromDate("", now), { ok: true, closesAt: null });
  assert.deepEqual(closesAtFromDate(null, now), { ok: true, closesAt: null });
  assert.deepEqual(closesAtFromDate("  ", now), { ok: true, closesAt: null });
});

test("a close date closes at the end of that day, UTC; today still counts", () => {
  assert.deepEqual(closesAtFromDate("2026-12-20", now), { ok: true, closesAt: "2026-12-20T23:59:59Z" });
  assert.deepEqual(closesAtFromDate("2026-12-14", now), { ok: true, closesAt: "2026-12-14T23:59:59Z" });
});

test("a past date, or a date that isn't one, is refused", () => {
  assert.deepEqual(closesAtFromDate("2026-12-13", now), { ok: false, error: "The close date must be in the future." });
  for (const bad of ["2026-02-30", "14/12/2026", "2026-12-1", "tomorrow"]) {
    assert.equal(closesAtFromDate(bad, now).ok, false, String(bad));
  }
});

test("the date input's minimum is today in UTC", () => {
  assert.equal(todayUtc(now), "2026-12-14");
  assert.equal(todayUtc(new Date("2026-12-14T23:30:00-05:00")), "2026-12-15");
});

test("launch refusals in words", () => {
  assert.equal(launchErrorMessage({ code: "42501", message: "x" }), "Only your school's lead can start a Culture Scan.");
  assert.equal(launchErrorMessage({ code: "22023", message: "x" }), "The close date must be in the future.");
  assert.equal(launchErrorMessage({ code: "PGRST202", message: "x" }), "Starting a Culture Scan isn't set up on this site yet.");
  assert.equal(launchErrorMessage({ code: "XX000", message: "boom" }), "Couldn't start the Culture Scan: boom");
});

test("close refusals in words; the demo's is the function's own", () => {
  assert.equal(closeErrorMessage({ code: "42501", message: DEMO_CLOSE_NOTE }), DEMO_CLOSE_NOTE);
  assert.equal(
    closeErrorMessage({ code: "42501", message: "That survey isn't one of your school's." }),
    "Only your school's lead can close this survey."
  );
  assert.equal(closeErrorMessage({ code: "22023", message: "x" }), "This survey is already closed.");
  assert.equal(closeErrorMessage({ code: "PGRST202" }), "Closing a Culture Scan isn't set up on this site yet.");
  assert.equal(DEMO_CLOSE_NOTE, "Surveys can't be closed in the demo; a school lead closes them here");
});

test("the next wave is the highest + 1, or 1", () => {
  assert.equal(nextWave([]), 1);
  assert.equal(nextWave([{ wave: 1 }, { wave: 3 }, { wave: 2 }]), 4);
  assert.equal(nextWave([{ wave: null }]), 1);
});
