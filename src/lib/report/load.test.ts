// Run with `npm test`. The report's page states from the database's aggregate (script 023), including one and
// two respondents (S11), which used to crash the page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chooseReportSurvey, reportLoadFromAggregate, surveyLabel, type SurveyRow } from "./load.ts";
import { DIMENSIONS, type CultureScanAggregate } from "./stats.ts";

const SURVEY = { id: "ec3b0a3a-1e4b-4f47-bc50-de5b2832e60f", name: "School Culture Scan", wave: 1 };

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
      survey: SURVEY,
      n,
    });
  });

  test(`n = ${n}: a closed survey under the floor shows the floor, never the math`, () => {
    assert.deepEqual(reportLoadFromAggregate(countsOnly("below-floor", n), SURVEY), {
      status: "below-floor",
      survey: SURVEY,
      n,
      floor: 32,
    });
  });
}

test("no respondents yet: open with 0", () => {
  assert.deepEqual(reportLoadFromAggregate(countsOnly("open", 0), SURVEY), { status: "open", survey: SURVEY, n: 0 });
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

// ---------------------------------------------------------------- which survey (S12)

const NOW = new Date("2026-12-13T12:00:00Z");

function row(id: string, wave: number | null, status: string, closesAt: string | null, createdAt = "2026-07-20T00:00:00Z"): SurveyRow {
  return { id, name: "School Culture Scan", wave, status, closes_at: closesAt, created_at: createdAt };
}

test("two closed waves: the later wave", () => {
  const got = chooseReportSurvey(
    [row("w1", 1, "closed", "2026-07-20T00:00:00Z"), row("w2", 2, "closed", "2026-11-01T00:00:00Z")],
    NOW
  );
  assert.equal(got?.id, "w2");
});

test("one closed and a newer open wave: the closed one", () => {
  const got = chooseReportSurvey([row("w2", 2, "active", null), row("w1", 1, "closed", "2026-07-20T00:00:00Z")], NOW);
  assert.equal(got?.id, "w1");
});

test("closed by status alone or by a passed close date both count; a future close date does not", () => {
  assert.equal(chooseReportSurvey([row("a", 1, "closed", null), row("b", 2, "active", "2027-01-01T00:00:00Z")], NOW)?.id, "a");
  assert.equal(chooseReportSurvey([row("a", 1, "active", "2026-12-01T00:00:00Z"), row("b", 2, "draft", null)], NOW)?.id, "a");
});

test("same wave: the later close date, then the later creation", () => {
  assert.equal(
    chooseReportSurvey([row("a", 1, "closed", "2026-07-01T00:00:00Z"), row("b", 1, "closed", "2026-08-01T00:00:00Z")], NOW)?.id,
    "b"
  );
  assert.equal(
    chooseReportSurvey(
      [row("a", null, "closed", null, "2026-07-01T00:00:00Z"), row("b", null, "closed", null, "2026-08-01T00:00:00Z")],
      NOW
    )?.id,
    "b"
  );
});

test("none closed: the latest open one, so the page can show its count", () => {
  const got = chooseReportSurvey([row("w1", 1, "draft", null), row("w2", 2, "active", null)], NOW);
  assert.equal(got?.id, "w2");
});

test("no survey at all: null", () => {
  assert.equal(chooseReportSurvey([], NOW), null);
});

test("the label names the wave when there is one", () => {
  assert.equal(surveyLabel(SURVEY), "School Culture Scan · wave 1");
  assert.equal(surveyLabel({ ...SURVEY, wave: null }), "School Culture Scan");
});
