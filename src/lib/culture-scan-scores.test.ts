// Run with `npm test`. What CultureScanScores draws: efficacy first, one decimal, and the line under the grid.
import { test } from "node:test";
import assert from "node:assert/strict";
import { scoreRows, scoresMeta } from "./culture-scan-scores.ts";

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

test("the line under the grid", () => {
  assert.equal(scoresMeta(50), "Out of 6 · 50 respondents");
  assert.equal(scoresMeta(1), "Out of 6 · 1 respondent");
});
