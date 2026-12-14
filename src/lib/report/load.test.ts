// Run with `npm test`. The report's page states from the database's aggregate (script 023), including one and
// two respondents (S11), which used to crash the page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { reportLoadFromAggregate } from "./load.ts";
import { DIMENSIONS, type CultureScanAggregate } from "./stats.ts";

const SURVEY = "ec3b0a3a-1e4b-4f47-bc50-de5b2832e60f";

/** Counts only, as 023 returns for an open or below-floor survey. */
function countsOnly(status: "open" | "below-floor", n: number): CultureScanAggregate {
  return { status, n, dropped: 0, synthetic_n: 0, headcount: 53, floor: 32 };
}

/** A released aggregate with a valid covariance (unit variances, correlations 0.3). */
function released(n: number, syntheticN: number): CultureScanAggregate {
  return {
    status: "released",
    n,
    dropped: 1,
    synthetic_n: syntheticN,
    headcount: 53,
    floor: 32,
    dimensions: DIMENSIONS.map((d, i) => ({ dimension: d, items: 5, mean: 3 + i * 0.5, sd: 1 })),
    covariance: DIMENSIONS.map((_, i) => DIMENSIONS.map((_, j) => (i === j ? 1 : 0.3))),
  };
}

for (const n of [1, 2]) {
  test(`n = ${n}: an open survey shows its count, never the math`, () => {
    assert.deepEqual(reportLoadFromAggregate(countsOnly("open", n), SURVEY), {
      status: "open",
      surveyId: SURVEY,
      n,
    });
  });

  test(`n = ${n}: a closed survey under the floor shows the floor, never the math`, () => {
    assert.deepEqual(reportLoadFromAggregate(countsOnly("below-floor", n), SURVEY), {
      status: "below-floor",
      surveyId: SURVEY,
      n,
      floor: 32,
    });
  });
}

test("no respondents yet: open with 0", () => {
  assert.deepEqual(reportLoadFromAggregate(countsOnly("open", 0), SURVEY), { status: "open", surveyId: SURVEY, n: 0 });
});

test("a released aggregate becomes the report, with the synthetic flag from synthetic_n", () => {
  const load = reportLoadFromAggregate(released(50, 50), SURVEY);
  assert.equal(load.status, "ok");
  if (load.status !== "ok") return;
  assert.equal(load.stats.n, 50);
  assert.equal(load.stats.droppedCount, 1);
  assert.equal(load.stats.dimensions.efficacy.mean, 4.5);
  assert.equal(load.includesSynthetic, true);

  const real = reportLoadFromAggregate(released(40, 0), SURVEY);
  assert.equal(real.status === "ok" && real.includesSynthetic, false);
});

test("022's aggregate (no status) or nothing at all is misconfigured, not released", () => {
  const { status: _omit, ...old } = released(50, 50);
  void _omit;
  for (const data of [old, null, {}]) {
    const load = reportLoadFromAggregate(data, SURVEY);
    assert.equal(load.status, "misconfigured");
    assert.match(load.status === "misconfigured" ? load.message : "", /023/);
  }
});
