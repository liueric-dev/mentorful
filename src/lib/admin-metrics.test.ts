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

test("participation percents: hidden counts read 'fewer than 5'", () => {
  assert.equal(participationPercent(32, 51), "63%");
  assert.equal(participationPercent(33, 51), "65%");
  assert.equal(participationPercent(14, 51), "27%");
  assert.equal(participationPercent(null, 51), "fewer than 5");
  assert.equal(participationPercent(null, 3), "fewer than 5");
  assert.equal(participationPercent(null, 0), "fewer than 5");
  assert.equal(participationPercent(5, 0), "n/a");
});

const demoTotals = {
  teachers: 51,
  hosted: 32,
  visited: 33,
  debrief: 32,
  complete: 14,
  visits: 33,
  departments: [
    { department: "Arts", teachers: 5, hosted: null, visited: null, debrief: null, complete: null },
    { department: "Math", teachers: 8, hosted: 6, visited: 5, debrief: 5, complete: null },
  ],
};

test("completion totals of the right shape are kept as they are", () => {
  assert.deepEqual(parseCompletionTotals(demoTotals), demoTotals);
  assert.deepEqual(parseCompletionTotals({ ...demoTotals, departments: [] }), { ...demoTotals, departments: [] });
});

test("completion totals of the wrong shape give null", () => {
  assert.equal(parseCompletionTotals(null), null);
  assert.equal(parseCompletionTotals([]), null);
  assert.equal(parseCompletionTotals({ ...demoTotals, teachers: null }), null);
  assert.equal(parseCompletionTotals({ ...demoTotals, visits: null }), null);
  assert.equal(parseCompletionTotals({ ...demoTotals, hosted: "32" }), null);
  assert.equal(parseCompletionTotals({ ...demoTotals, complete: undefined }), null);
  assert.equal(parseCompletionTotals({ ...demoTotals, departments: null }), null);
  assert.equal(
    parseCompletionTotals({ ...demoTotals, departments: [{ ...demoTotals.departments[0], department: null }] }),
    null,
  );
  assert.equal(parseCompletionTotals({ ...demoTotals, departments: [null] }), null);
});
