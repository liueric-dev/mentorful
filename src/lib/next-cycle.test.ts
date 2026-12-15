// Run with `npm test`. The teacher's next-cycle line (C14, task 50): the sentence for both roles, one and none;
// one suggestion per role, the newest; and when the line shows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mySuggestions, nextCycleSentence, showsNextCycle } from "./next-cycle.ts";

const TODAY = "2026-12-15";

test("the sentence: both roles, one, none; the last sentence always stays", () => {
  const base = { cycleName: "Spring 2027", startsAt: "2027-01-12", today: TODAY };
  assert.deepEqual(nextCycleSentence({ ...base, visit: "Owen Perez", host: "Hana Sato" }), {
    lead: "Spring 2027 starts Jan 12.",
    rest: "You’d like to visit Owen Perez and host Hana Sato. Your school lead makes the pairs.",
  });
  assert.equal(
    nextCycleSentence({ ...base, visit: "Owen Perez", host: null }).rest,
    "You’d like to visit Owen Perez. Your school lead makes the pairs.",
  );
  assert.equal(
    nextCycleSentence({ ...base, visit: null, host: "Hana Sato" }).rest,
    "You’d like to host Hana Sato. Your school lead makes the pairs.",
  );
  assert.equal(
    nextCycleSentence({ ...base, visit: null, host: null }).rest,
    "Anyone you’d like to work with? Your school lead makes the pairs.",
  );
  assert.equal(nextCycleSentence({ ...base, startsAt: null, visit: null, host: null }).lead, "Spring 2027 is next.");
});

const p = (id: string, host_id: string, visitor_id: string, created_at: string, status = "pending", requested_by = "me", cycle_id = "next") => ({
  id,
  host_id,
  visitor_id,
  cycle_id,
  status,
  requested_by,
  created_at,
});

test("one suggestion per role: the teacher's own, the newest, a dismissed one dropped", () => {
  const rows = [
    p("v-old", "owen", "me", "2026-12-01T10:00:00Z"),
    p("v-new", "hana", "me", "2026-12-02T10:00:00Z"),
    p("h-rejected", "me", "ben", "2026-12-03T10:00:00Z", "rejected"),
    p("h-theirs", "me", "maya", "2026-12-04T10:00:00Z", "pending", "maya"),
    p("other-cycle", "me", "kofi", "2026-12-05T10:00:00Z", "pending", "me", "fall"),
  ];
  const s = mySuggestions(rows, "me", "next");
  assert.equal(s.visit?.id, "v-new");
  assert.equal(s.host, null);
  const withHost = mySuggestions([...rows, p("h1", "me", "laura", "2026-12-06T10:00:00Z", "approved")], "me", "next");
  assert.equal(withHost.host?.id, "h1");
});

test("the line shows for a cycle that hasn't started and isn't the visit cards' cycle", () => {
  assert.equal(showsNextCycle({ id: "next", starts_at: "2027-01-12" }, "fall", TODAY), true);
  assert.equal(showsNextCycle({ id: "fall", starts_at: "2026-09-01" }, "fall", TODAY), false);
  assert.equal(showsNextCycle({ id: "next", starts_at: TODAY }, "fall", TODAY), false);
  assert.equal(showsNextCycle({ id: "next", starts_at: "2027-01-12" }, "next", TODAY), false);
  assert.equal(showsNextCycle(null, "fall", TODAY), false);
});
