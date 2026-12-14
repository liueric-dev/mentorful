// Run with `npm test`. What CultureScanScores draws (tasks 32 and 33): efficacy first, one decimal, bar lengths
// on the 1-6 scale.
import { test } from "node:test";
import assert from "node:assert/strict";
import { barPercent, scoreRows, scoresMeta } from "./culture-scan-scores.ts";

const MEANS = { structural: 3.1, relational: 4.613, cognitive: 4.517, efficacy: 4.536 };

test("efficacy first and marked as the lead, then instrument order", () => {
  const rows = scoreRows(MEANS);
  assert.deepEqual(
    rows.map((r) => r.dimension),
    ["efficacy", "structural", "relational", "cognitive"]
  );
  assert.deepEqual(
    rows.map((r) => r.lead),
    [true, false, false, false]
  );
  assert.equal(rows[0].label, "Collective efficacy");
  assert.equal(rows[1].label, "Structural");
});

test("one decimal, as /report shows them", () => {
  assert.deepEqual(
    scoreRows(MEANS).map((r) => r.text),
    ["4.5", "3.1", "4.6", "4.5"]
  );
});

test("bar length is the mean's place on the 1-6 scale", () => {
  assert.equal(barPercent(1), 0);
  assert.equal(barPercent(6), 100);
  assert.equal(barPercent(3.5), 50);
});

test("bar length is clamped, and 0 for a non-number", () => {
  assert.equal(barPercent(0.5), 0);
  assert.equal(barPercent(7), 100);
  assert.equal(barPercent(Number.NaN), 0);
});

test("the line under the bars", () => {
  assert.equal(scoresMeta(50, 1), "50 respondents · wave 1");
  assert.equal(scoresMeta(1, 2), "1 respondent · wave 2");
  assert.equal(scoresMeta(46, null), "46 respondents");
});
