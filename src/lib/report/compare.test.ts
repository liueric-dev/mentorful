// Run with `npm test`. Baseline against follow-up (S4, task 36): the standard error, the noise line on each side
// and at an exact tie, the choice of the earlier survey, the demo's two waves worked out, and the instrument hash
// the slide names.
import { test } from "node:test";
import assert from "node:assert/strict";
import { changeLabel, compareWaves, differenceSe, fmtDifference, type WaveStats } from "./compare.ts";
import { chooseComparisonSurvey, type SurveyRow } from "./load.ts";
import { computeReportStats, DIMENSIONS, type Dimension } from "./stats.ts";
import { INSTRUMENT_HASH } from "./deck.ts";
import { fallbackItems, generateWave, WAVES } from "../../../scripts/seed-synthetic-culture-scan.ts";
import { instrumentHash, ITEMS } from "../../../scripts/seed-culture-scan-items.ts";

const S1 = { id: "s1", name: "School Culture Scan", wave: 1 };
const S2 = { id: "s2", name: "School Culture Scan", wave: 2 };

/** Every dimension with the same mean and SD. */
function flat(n: number, mean: number, sd: number): WaveStats {
  return {
    n,
    dimensions: Object.fromEntries(DIMENSIONS.map((d) => [d, { mean, sd }])) as Record<
      Dimension,
      { mean: number; sd: number }
    >,
  };
}

test("standard error of the difference: sqrt(sd1²/n1 + sd2²/n2)", () => {
  assert.equal(differenceSe(1, 32, 1, 32), 0.25);
  assert.equal(differenceSe(2, 4, 0, 10), 1);
  assert.ok(Math.abs(differenceSe(1.109, 50, 1.081, 46) - Math.sqrt(1.109 ** 2 / 50 + 1.081 ** 2 / 46)) < 1e-15);
});

test("each side of the noise line", () => {
  // se 0.25, so the line is 0.5.
  assert.equal(changeLabel(0.49, 0.25), "within noise");
  assert.equal(changeLabel(-0.49, 0.25), "within noise");
  assert.equal(changeLabel(0.51, 0.25), "up");
  assert.equal(changeLabel(-0.51, 0.25), "down");
});

test("an exact tie (difference exactly twice its standard error) is not smaller, so it is up or down", () => {
  // sd 1, n 32 on both sides: se = sqrt(1/32 + 1/32) = 0.25 exactly; means 3.0 and 3.5 differ by exactly 0.5.
  const up = compareWaves({ survey: S1, stats: flat(32, 3, 1) }, { survey: S2, stats: flat(32, 3.5, 1) });
  for (const c of up.changes) {
    assert.equal(c.se, 0.25);
    assert.equal(c.difference, 0.5);
    assert.equal(c.label, "up");
  }
  const down = compareWaves({ survey: S1, stats: flat(32, 3.5, 1) }, { survey: S2, stats: flat(32, 3, 1) });
  assert.ok(down.changes.every((c) => c.difference === -0.5 && c.label === "down"));
});

test("no difference is within noise, even with no spread", () => {
  assert.equal(changeLabel(0, 0), "within noise");
  assert.equal(changeLabel(0.01, 0), "up");
});

test("efficacy first, later minus earlier, and both waves named", () => {
  const c = compareWaves({ survey: S1, stats: flat(40, 3, 1) }, { survey: S2, stats: flat(30, 2.5, 1) });
  assert.deepEqual(
    c.changes.map((x) => x.dimension),
    ["efficacy", "structural", "relational", "cognitive"]
  );
  assert.equal(c.changes[0].difference, -0.5);
  assert.deepEqual(c.earlier, { survey: S1, n: 40 });
  assert.deepEqual(c.later, { survey: S2, n: 30 });
});

test("the difference to two decimals, signed, with a true minus sign", () => {
  assert.equal(fmtDifference(0.5123), "+0.51");
  assert.equal(fmtDifference(-0.0457), "−0.05");
  assert.equal(fmtDifference(0.001), "0.00");
  assert.equal(fmtDifference(-0.001), "0.00");
});

// ------------------------------------------------------------ which survey

const NOW = new Date("2026-12-14T12:00:00Z");
function row(id: string, wave: number | null, status: string, closes_at: string | null = null): SurveyRow {
  return { id, name: "School Culture Scan", wave, status, closes_at, created_at: "2026-01-01T00:00:00Z" };
}

test("the next-lower wave, closed", () => {
  const w1 = row("w1", 1, "closed");
  const w2 = row("w2", 2, "closed");
  const w3 = row("w3", 3, "active");
  assert.equal(chooseComparisonSurvey([w1, w2, w3], w2, NOW)?.id, "w1");
  // The report's own survey is never its comparison, and a higher wave never is.
  assert.equal(chooseComparisonSurvey([w1, w2, w3], w1, NOW), null);
});

test("an older wave is never skipped to", () => {
  const w1 = row("w1", 1, "closed");
  const w2 = row("w2", 2, "active");
  const w3 = row("w3", 3, "closed");
  assert.equal(chooseComparisonSurvey([w1, w2, w3], w3, NOW), null);
});

test("a close date in the past counts as closed", () => {
  const w1 = row("w1", 1, "active", "2026-07-20T16:40:00Z");
  const w2 = row("w2", 2, "closed");
  assert.equal(chooseComparisonSurvey([w1, w2], w2, NOW)?.id, "w1");
});

test("no comparison: the only survey, no lower wave, or the report's survey has no wave", () => {
  const w1 = row("w1", 1, "closed");
  assert.equal(chooseComparisonSurvey([w1], w1, NOW), null);
  const unnumbered = row("x", null, "closed");
  assert.equal(chooseComparisonSurvey([w1, unnumbered], unnumbered, NOW), null);
  assert.equal(chooseComparisonSurvey([unnumbered, w1], w1, NOW), null);
});

test("two closed surveys of the next-lower wave: the newest", () => {
  const a = { ...row("a", 1, "closed"), closes_at: "2026-03-01T00:00:00Z" };
  const b = { ...row("b", 1, "closed"), closes_at: "2026-04-01T00:00:00Z" };
  const w2 = row("w2", 2, "closed");
  assert.equal(chooseComparisonSurvey([a, b, w2], w2, NOW)?.id, "b");
});

// ------------------------------------------------------------ the demo

test("the demo: wave 1 (50) against wave 2 (46), worked out", () => {
  const items = fallbackItems();
  const s1 = computeReportStats(generateWave(items, WAVES[1]).rows, items);
  const s2 = computeReportStats(generateWave(items, WAVES[2]).rows, items);
  assert.equal(s1.n, 50);
  assert.equal(s2.n, 46);
  const c = compareWaves({ survey: S1, stats: s1 }, { survey: S2, stats: s2 });
  const f = (x: number) => x.toFixed(4);
  assert.deepEqual(
    c.changes.map((x) => [x.dimension, f(x.earlier), f(x.later), f(x.difference), f(x.se), x.label]),
    [
      // dimension    wave 1    wave 2    diff       SE        label          (2·SE)
      ["efficacy", "4.5360", "4.5826", "0.0466", "0.2231", "within noise"], // 0.4463
      ["structural", "3.1000", "3.6123", "0.5123", "0.2235", "up"], //         0.4471
      ["relational", "4.6133", "4.7077", "0.0944", "0.1993", "within noise"], // 0.3986
      ["cognitive", "4.5167", "4.4710", "-0.0457", "0.1993", "within noise"], // 0.3985
    ]
  );
  // Structural clears the line by more than .05 (task 34 chose the seed for it).
  const st = c.changes[1];
  assert.ok(st.difference - 2 * st.se > 0.05);
});

test("the instrument hash the slide names is the frozen instrument's", () => {
  assert.equal(INSTRUMENT_HASH, instrumentHash(ITEMS));
});
