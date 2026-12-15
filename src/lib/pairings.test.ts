// Run with `npm test` (Node's built-in test runner; no packages needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canRequestPairing,
  cycleEndedMessage,
  duplicateMessage,
  isRlsRefusal,
  pairableColleagues,
  pickActiveCycle,
  requestCycleRefusal,
  requestStatusLabel,
  validatePairingRequest,
} from "./pairings.ts";

const DOMAINS = ["CLASSROOM", "PLANNING", "COMMUNICATION", "ASSESSMENT", "CELEBRATIONS"];
const ME = "11111111-1111-4111-8111-111111111111";
const THEM = "22222222-2222-4222-8222-222222222222";

test("no active cycle: null", () => {
  assert.equal(pickActiveCycle([]), null);
  assert.equal(pickActiveCycle(null), null);
  assert.equal(
    pickActiveCycle([
      { id: "a", status: "complete", starts_at: "2025-09-01" },
      { id: "b", status: "upcoming", starts_at: "2027-01-05" },
    ]),
    null
  );
});

test("the only active cycle, whatever else exists", () => {
  const got = pickActiveCycle([
    { id: "a", status: "complete", starts_at: "2027-09-01" },
    { id: "b", status: "active", starts_at: "2026-01-05" },
    { id: "c", status: "upcoming", starts_at: "2028-01-05" },
  ]);
  assert.equal(got?.id, "b");
});

test("several active: the newest by starts_at", () => {
  const got = pickActiveCycle([
    { id: "old", status: "active", starts_at: "2025-09-01" },
    { id: "new", status: "active", starts_at: "2026-01-05" },
    { id: "mid", status: "active", starts_at: "2025-11-01" },
  ]);
  assert.equal(got?.id, "new");
});

test("a missing start date sorts last; ties go to the newest created", () => {
  assert.equal(
    pickActiveCycle([
      { id: "nodate", status: "active", starts_at: null },
      { id: "dated", status: "active", starts_at: "2020-01-01" },
    ])?.id,
    "dated"
  );
  assert.equal(
    pickActiveCycle([
      { id: "first", status: "active", starts_at: "2026-01-05", created_at: "2026-12-01T00:00:00Z" },
      { id: "second", status: "active", starts_at: "2026-01-05", created_at: "2026-12-02T00:00:00Z" },
    ])?.id,
    "second"
  );
});

test("you host: they visit your classroom", () => {
  assert.deepEqual(
    validatePairingRequest(
      { colleague_id: THEM, direction: "host", domain: "PLANNING", strategic_tag: "  AI Adoption " },
      { meId: ME, domains: DOMAINS }
    ),
    { ok: true, value: { host_id: ME, visitor_id: THEM, domain: "PLANNING", strategic_tag: "AI Adoption" } }
  );
});

test("you visit: you go to their classroom", () => {
  assert.deepEqual(
    validatePairingRequest(
      { colleague_id: THEM, direction: "visit", domain: "CELEBRATIONS", strategic_tag: "Joy" },
      { meId: ME, domains: DOMAINS }
    ),
    { ok: true, value: { host_id: THEM, visitor_id: ME, domain: "CELEBRATIONS", strategic_tag: "Joy" } }
  );
});

test("refused: no colleague, yourself, no direction, bad domain, blank tag", () => {
  const ctx = { meId: ME, domains: DOMAINS };
  const ok = { colleague_id: THEM, direction: "host", domain: "PLANNING", strategic_tag: "x" };
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ ...ok, colleague_id: "" }, /Choose a colleague\./],
    [{ ...ok, colleague_id: ME }, /other than yourself/],
    [{ ...ok, direction: "both" }, /who visits whose/],
    [{ ...ok, direction: undefined }, /who visits whose/],
    [{ ...ok, domain: "" }, /Choose a domain/],
    [{ ...ok, domain: "structural" }, /listed domains/],
    [{ ...ok, strategic_tag: "   " }, /strategic tag/],
    [{ ...ok, strategic_tag: null }, /strategic tag/],
  ];
  for (const [fields, msg] of cases) {
    const got = validatePairingRequest(fields, ctx);
    assert.equal(got.ok, false);
    if (!got.ok) assert.match(got.error, msg);
  }
});

test("a duplicate's message depends on the existing pairing's status", () => {
  assert.match(duplicateMessage("pending"), /waiting for your school lead/);
  assert.match(duplicateMessage("approved"), /already paired/);
  assert.match(duplicateMessage("rejected"), /can't be asked for again/);
  assert.match(duplicateMessage(null), /already exists/);
});

test("request labels", () => {
  assert.equal(requestStatusLabel("pending"), "Waiting for your school lead");
  assert.equal(requestStatusLabel("rejected"), "Not approved");
});

test("RLS refusals are recognised by code or message", () => {
  assert.equal(isRlsRefusal({ code: "42501", message: "permission denied" }), true);
  assert.equal(
    isRlsRefusal({ code: null, message: 'new row violates row-level security policy for table "pairings"' }),
    true
  );
  assert.equal(isRlsRefusal({ code: "23505", message: "duplicate key" }), false);
  assert.equal(isRlsRefusal(null), false);
});

test("pairable colleagues: teachers only, never yourself (C11)", () => {
  const people = [
    { id: ME, role: "teacher" },
    { id: THEM, role: "teacher" },
    { id: "lead", role: "admin" },
    { id: "unknown", role: null },
    { id: "no-role" },
  ];
  assert.deepEqual(
    pairableColleagues(people, ME).map((p) => p.id),
    [THEM]
  );
  assert.deepEqual(pairableColleagues(null, ME), []);
});

test("only a teacher may ask to be paired", () => {
  assert.equal(canRequestPairing("teacher"), true);
  assert.equal(canRequestPairing("admin"), false);
  assert.equal(canRequestPairing(null), false);
  assert.equal(canRequestPairing(undefined), false);
});

test("requestCycleRefusal: an active cycle past its end date takes no requests (C13)", () => {
  const fall = { name: "Fall 2025", status: "active", ends_at: "2025-12-20" };
  assert.equal(requestCycleRefusal(fall, "2025-12-20"), null, "its last day still takes requests");
  assert.equal(requestCycleRefusal(fall, "2025-12-21"), cycleEndedMessage("Fall 2025"));
  assert.equal(
    requestCycleRefusal(fall, "2026-12-14"),
    "Fall 2025 has ended. Requests open when your school lead starts the next cycle."
  );
  assert.equal(requestCycleRefusal({ name: "Spring", status: "active", ends_at: null }, "2099-01-01"), null);
  assert.equal(requestCycleRefusal({ name: null, status: "active", ends_at: "2020-01-01" }, "2026-01-01"),
    "This cycle has ended. Requests open when your school lead starts the next cycle.");
});
