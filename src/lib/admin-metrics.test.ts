// Run with `npm test` (Node's built-in test runner; no packages needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import { alignmentMetric, parseCompletionTotals, participationPercent, wholePercent } from "./admin-metrics.ts";

test("whole percents round to the nearest point", () => {
  assert.equal(wholePercent(10, 33), "30%");
  assert.equal(wholePercent(2, 3), "67%");
  assert.equal(wholePercent(0, 5), "0%");
  assert.equal(wholePercent(5, 5), "100%");
});

test("the demo cycle: 10 of 33 records tagged AI Adoption", () => {
  assert.deepEqual(alignmentMetric({ submitted: 33, aligned: 10, priority: "AI Adoption" }, false), {
    value: "30%",
    note: "10 of 33 records tagged AI Adoption",
  });
});

test("a hidden aligned count reads as its reason, never n/a (044, P17)", () => {
  assert.deepEqual(
    alignmentMetric({ submitted: 12, aligned: null, priority: "Belonging", hidden: { aligned: "few" } }, false),
    { value: "fewer than 5", note: "of 12 records tagged Belonging" },
  );
  assert.deepEqual(
    alignmentMetric({ submitted: 12, aligned: null, priority: "Belonging", hidden: { aligned: "most" } }, false),
    { value: "all but fewer than 5", note: "of 12 records tagged Belonging" },
  );
  // A reason the page doesn't know, or none given: "hidden", which is true whatever it was.
  const hidden = { value: "hidden", note: "of 12 records tagged Belonging" };
  assert.deepEqual(
    alignmentMetric({ submitted: 12, aligned: null, priority: "Belonging", hidden: { aligned: "other" } }, false),
    hidden,
  );
  assert.deepEqual(alignmentMetric({ submitted: 12, aligned: null, priority: "Belonging", hidden: {} }, false), hidden);
  assert.deepEqual(alignmentMetric({ submitted: 12, aligned: null, priority: "Belonging" }, false), hidden);
});

test("shown counts are unchanged by an empty hidden", () => {
  assert.deepEqual(alignmentMetric({ submitted: 33, aligned: 10, priority: "AI Adoption", hidden: {} }, false), {
    value: "30%",
    note: "10 of 33 records tagged AI Adoption",
  });
  assert.deepEqual(
    alignmentMetric(
      { submitted: null, aligned: null, priority: "AI Adoption", hidden: { submitted: "few", aligned: "few" } },
      false,
    ),
    { value: "n/a", note: "fewer than 5 records" },
  );
});

// 028 before 044 could return this; 044 hides it ("few").
test("none aligned is 0%, not n/a", () => {
  assert.deepEqual(alignmentMetric({ submitted: 5, aligned: 0, priority: "Belonging" }, false), {
    value: "0%",
    note: "0 of 5 records tagged Belonging",
  });
});

test("under 5 submitted records: no percent", () => {
  assert.deepEqual(alignmentMetric({ submitted: null, aligned: null, priority: "AI Adoption" }, false), {
    value: "n/a",
    note: "fewer than 5 records",
  });
});

test("no priority on the cycle, whatever the counts", () => {
  const none = { value: "n/a", note: "no priority set" };
  assert.deepEqual(alignmentMetric({ submitted: 12, aligned: null, priority: null }, false), none);
  assert.deepEqual(alignmentMetric({ submitted: null, aligned: null, priority: null }, false), none);
  assert.deepEqual(alignmentMetric({ submitted: 12, aligned: null, priority: "  " }, false), none);
});

test("an error or a result of the wrong shape never shows a number", () => {
  const na = { value: "n/a", note: "not available" };
  assert.deepEqual(alignmentMetric(null, true), na);
  assert.deepEqual(alignmentMetric({ submitted: 33, aligned: 10, priority: "AI Adoption" }, true), na);
  assert.deepEqual(alignmentMetric(null, false), na);
  assert.deepEqual(alignmentMetric(42, false), na);
  assert.deepEqual(alignmentMetric([], false), na);
  assert.deepEqual(alignmentMetric({ submitted: "33", aligned: 10, priority: "AI Adoption" }, false), na);
  assert.deepEqual(alignmentMetric({ submitted: 5, aligned: 6, priority: "AI Adoption" }, false), na);
});

test("no cycle to ask about", () => {
  assert.deepEqual(alignmentMetric(undefined, false), { value: "n/a", note: "no cycle" });
});

test("participation percents: hidden counts read as their reason", () => {
  assert.equal(participationPercent(32, 51), "63%");
  assert.equal(participationPercent(33, 51), "65%");
  assert.equal(participationPercent(14, 51), "27%");
  assert.equal(participationPercent(null, 51), "fewer than 5");
  assert.equal(participationPercent(null, 3), "fewer than 5");
  assert.equal(participationPercent(null, 0), "fewer than 5");
  assert.equal(participationPercent(null, 8, "few"), "fewer than 5");
  assert.equal(participationPercent(null, 8, "most"), "all but fewer than 5");
  assert.equal(participationPercent(null, 12, "secondary"), "hidden");
  assert.equal(participationPercent(5, 0), "n/a");
});

// The demo cycle as 037 returns it (two departments of nine).
const demoTotals = {
  teachers: 51,
  hosted: 32,
  visited: 33,
  debrief: 32,
  complete: 14,
  hidden: {},
  visits: 33,
  departments: [
    {
      department: "Arts",
      teachers: 5,
      hosted: null,
      visited: null,
      debrief: null,
      complete: null,
      hidden: { hosted: "few", visited: "few", debrief: "few", complete: "few" },
    },
    {
      department: "Math",
      teachers: 8,
      hosted: null,
      visited: null,
      debrief: null,
      complete: null,
      hidden: { hosted: "most", visited: "most", debrief: "most", complete: "few" },
    },
  ],
};

test("completion totals of the right shape are kept as they are", () => {
  assert.deepEqual(parseCompletionTotals(demoTotals), demoTotals);
  assert.deepEqual(parseCompletionTotals({ ...demoTotals, departments: [] }), { ...demoTotals, departments: [] });
});

test("each band is read: few, most and secondary", () => {
  const raw = {
    teachers: 46,
    hosted: 22,
    visited: 22,
    debrief: null,
    complete: null,
    hidden: { debrief: "most", complete: "few" },
    visits: 22,
    departments: [
      { department: "Alpha", teachers: 12, hosted: 7, visited: 7, debrief: 7, complete: 7, hidden: {} },
      {
        department: "Epsilon",
        teachers: 12,
        hosted: null,
        visited: 6,
        debrief: 6,
        complete: 6,
        hidden: { hosted: "secondary" },
      },
      { department: "Gamma", teachers: 10, hosted: null, visited: 6, debrief: 6, complete: 6, hidden: { hosted: "few" } },
    ],
  };
  const t = parseCompletionTotals(raw);
  assert.ok(t);
  assert.deepEqual(t.hidden, { debrief: "most", complete: "few" });
  assert.equal(participationPercent(t.debrief, t.teachers, t.hidden.debrief), "all but fewer than 5");
  assert.equal(participationPercent(t.complete, t.teachers, t.hidden.complete), "fewer than 5");
  assert.equal(participationPercent(t.hosted, t.teachers, t.hidden.hosted), "48%");
  const [alpha, epsilon, gamma] = t.departments;
  assert.deepEqual(alpha.hidden, {});
  assert.equal(participationPercent(epsilon.hosted, epsilon.teachers, epsilon.hidden.hosted), "hidden");
  assert.equal(participationPercent(gamma.hosted, gamma.teachers, gamma.hidden.hosted), "fewer than 5");
});

test("no 'hidden' (029, before 037): every null reads 'fewer than 5'", () => {
  const old = {
    teachers: 51,
    hosted: 32,
    visited: 33,
    debrief: 32,
    complete: 14,
    visits: 33,
    departments: [{ department: "English", teachers: 8, hosted: 5, visited: 5, debrief: 5, complete: null }],
  };
  const t = parseCompletionTotals(old);
  assert.ok(t);
  assert.deepEqual(t.hidden, {});
  assert.deepEqual(t.departments[0].hidden, { complete: "few" });
  assert.equal(participationPercent(t.departments[0].complete, 8, t.departments[0].hidden.complete), "fewer than 5");
});

test("a null with no known reason reads 'hidden', never a band it may not be", () => {
  const t = parseCompletionTotals({
    ...demoTotals,
    complete: null,
    hidden: { complete: "tiny" },
    departments: [{ ...demoTotals.departments[0], hidden: { hosted: "few" } }],
  });
  assert.ok(t);
  assert.equal(t.hidden.complete, "secondary");
  assert.equal(participationPercent(t.complete, 51, t.hidden.complete), "hidden");
  assert.deepEqual(t.departments[0].hidden, {
    hosted: "few",
    visited: "secondary",
    debrief: "secondary",
    complete: "secondary",
  });
});

test("completion totals of the wrong shape give null", () => {
  assert.equal(parseCompletionTotals(null), null);
  assert.equal(parseCompletionTotals([]), null);
  assert.equal(parseCompletionTotals({ ...demoTotals, teachers: null }), null);
  assert.equal(parseCompletionTotals({ ...demoTotals, visits: null }), null);
  assert.equal(parseCompletionTotals({ ...demoTotals, hosted: "32" }), null);
  assert.equal(parseCompletionTotals({ ...demoTotals, complete: undefined }), null);
  assert.equal(parseCompletionTotals({ ...demoTotals, departments: null }), null);
  assert.equal(parseCompletionTotals({ ...demoTotals, hidden: null }), null);
  assert.equal(parseCompletionTotals({ ...demoTotals, hidden: ["hosted"] }), null);
  // A number the database also says is hidden is contradictory.
  assert.equal(parseCompletionTotals({ ...demoTotals, hidden: { hosted: "few" } }), null);
  assert.equal(
    parseCompletionTotals({ ...demoTotals, departments: [{ ...demoTotals.departments[0], department: null }] }),
    null,
  );
  assert.equal(parseCompletionTotals({ ...demoTotals, departments: [null] }), null);
});
