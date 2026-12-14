// Run with `npm test` (Node's built-in test runner; no packages needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  END_NOT_AFTER_START,
  cycleInsertMessage,
  endDateForLength,
  isDate,
  pickCurrentCycle,
  validateCycle,
} from "./cycles.ts";

test("a quarter is 9 weeks including the start day: start + 62 days", () => {
  // Monday 2026-01-05 to Sunday 2026-03-08.
  assert.equal(endDateForLength("2026-01-05", "quarter"), "2026-03-08");
});

test("a semester is 18 weeks including the start day: start + 125 days", () => {
  assert.equal(endDateForLength("2026-01-05", "semester"), "2026-05-10");
});

test("end dates roll over months, years and leap days", () => {
  assert.equal(endDateForLength("2026-11-02", "quarter"), "2027-01-03");
  assert.equal(endDateForLength("2028-01-03", "quarter"), "2028-03-05"); // through Feb 29
  assert.equal(endDateForLength("2027-01-04", "quarter"), "2027-03-07"); // no Feb 29
  assert.equal(endDateForLength("2026-08-31", "semester"), "2027-01-03");
});

test("a daylight saving change does not move the end date", () => {
  // US clocks change on 2026-03-08 and 2026-11-01.
  assert.equal(endDateForLength("2026-03-02", "quarter"), "2026-05-03");
  assert.equal(endDateForLength("2026-09-07", "quarter"), "2026-11-08");
});

test("no end date is invented from a missing or bad start date", () => {
  assert.equal(endDateForLength("", "quarter"), "");
  assert.equal(endDateForLength("2026-02-30", "quarter"), "");
  assert.equal(endDateForLength("5 Jan 2026", "semester"), "");
});

test("isDate accepts only real YYYY-MM-DD days", () => {
  assert.equal(isDate("2028-02-29"), true);
  assert.equal(isDate("2027-02-29"), false);
  assert.equal(isDate("2026-13-01"), false);
  assert.equal(isDate("2026-1-5"), false);
});

const good = {
  name: "  Spring 2026 ",
  starts_at: "2026-01-05",
  ends_at: "2026-03-08",
  strategic_priority: "  AI Adoption ",
  status: "active",
};

test("a good cycle passes, trimmed", () => {
  assert.deepEqual(validateCycle(good), {
    ok: true,
    value: {
      name: "Spring 2026",
      starts_at: "2026-01-05",
      ends_at: "2026-03-08",
      strategic_priority: "AI Adoption",
      status: "active",
    },
  });
});

test("status defaults to upcoming; an empty priority is stored as null", () => {
  const r = validateCycle({ ...good, status: "", strategic_priority: "   " });
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.value.status, "upcoming");
    assert.equal(r.value.strategic_priority, null);
  }
  const missing = validateCycle({ name: "X", starts_at: "2026-01-05", ends_at: "2026-01-06" });
  assert.equal(missing.ok && missing.value.status, "upcoming");
});

function refused(fields: Parameters<typeof validateCycle>[0]): string {
  const r = validateCycle(fields);
  assert.equal(r.ok, false);
  return r.ok ? "" : r.error;
}

test("name, start and end are required", () => {
  assert.match(refused({ ...good, name: "   " }), /name/);
  assert.match(refused({ ...good, starts_at: "" }), /start date/);
  assert.match(refused({ ...good, ends_at: undefined }), /end date/);
});

test("the end date has to be after the start date", () => {
  assert.match(refused({ ...good, ends_at: "2026-01-04" }), /after the start date/);
  assert.match(refused({ ...good, ends_at: "2026-01-05" }), /after the start date/);
  assert.equal(validateCycle({ ...good, ends_at: "2026-01-06" }).ok, true);
});

test("dates that aren't real days are refused", () => {
  assert.match(refused({ ...good, starts_at: "2026-02-30" }), /start date isn't a real date/);
  assert.match(refused({ ...good, ends_at: "next Friday" }), /end date isn't a real date/);
});

test("only the schema's status words are accepted", () => {
  assert.match(refused({ ...good, status: "closed" }), /upcoming, active or complete/);
  assert.equal(validateCycle({ ...good, status: "complete" }).ok, true);
});

test("the database's date refusal (036) reads as the form's own message", () => {
  const refused = {
    code: "23514",
    message: 'new row for relation "cycles" violates check constraint "cycles_dates_check"',
  };
  assert.equal(cycleInsertMessage(refused), END_NOT_AFTER_START);
  const form = validateCycle({ name: "Spring", starts_at: "2027-01-04", ends_at: "2027-01-04" });
  assert.deepEqual(form, { ok: false, error: END_NOT_AFTER_START });
});

test("other database errors are left to the generic message", () => {
  assert.equal(
    cycleInsertMessage({
      code: "23514",
      message: 'new row for relation "cycles" violates check constraint "cycles_status_check"',
    }),
    null,
  );
  assert.equal(cycleInsertMessage({ code: "42501", message: "new row violates row-level security policy" }), null);
  assert.equal(cycleInsertMessage({ code: "23505", message: "cycles_dates_check" }), null);
  assert.equal(cycleInsertMessage(null), null);
  assert.equal(cycleInsertMessage(undefined), null);
});

// pickCurrentCycle (task 31, T1; task 30 uses it on /admin).
const cyc = (id: string, status: string | null, ends_at: string | null) => ({ id, status, ends_at });

test("no cycles: no current cycle", () => {
  assert.equal(pickCurrentCycle([]), null);
});

test("a single active cycle is the current one", () => {
  const a = cyc("a", "active", "2025-12-20");
  assert.equal(pickCurrentCycle([a]), a);
});

test("an active cycle beats a complete or upcoming one that ends later", () => {
  const active = cyc("a", "active", "2025-12-20");
  const later = cyc("b", "upcoming", "2026-06-01");
  const done = cyc("c", "complete", "2026-03-01");
  assert.equal(pickCurrentCycle([later, done, active]), active);
});

test("of two active cycles, the later end wins", () => {
  const early = cyc("a", "active", "2025-12-20");
  const late = cyc("b", "active", "2026-03-01");
  assert.equal(pickCurrentCycle([early, late]), late);
  assert.equal(pickCurrentCycle([late, early]), late);
});

test("with none active, the latest end wins whatever the status", () => {
  const done = cyc("a", "complete", "2025-12-20");
  const upcoming = cyc("b", "upcoming", "2026-03-01");
  assert.equal(pickCurrentCycle([done, upcoming]), upcoming);
  assert.equal(pickCurrentCycle([cyc("x", null, "2024-01-01"), done]), done);
});

test("a tie on the end date goes to the smaller id, in either input order", () => {
  const a = cyc("16ddcc27", "active", "2025-12-20");
  const b = cyc("d3300000", "active", "2025-12-20");
  assert.equal(pickCurrentCycle([a, b]), a);
  assert.equal(pickCurrentCycle([b, a]), a);
});

test("a missing end date sorts after every date; all missing, the smaller id", () => {
  const open = cyc("a", "active", null);
  const dated = cyc("b", "active", "2020-01-01");
  assert.equal(pickCurrentCycle([open, dated]), dated);
  const x = cyc("x", "complete", null);
  const y = cyc("y", "complete", null);
  assert.equal(pickCurrentCycle([y, x]), x);
});

test("the input array is left as it was", () => {
  const list = [cyc("b", "complete", "2025-01-01"), cyc("a", "active", "2024-01-01"), cyc("c", "upcoming", "2026-01-01")];
  const before = list.map((c) => c.id).join();
  pickCurrentCycle(list);
  assert.equal(list.map((c) => c.id).join(), before);
});
