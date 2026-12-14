// Run with `npm test`. /admin's Culture Scan card (task 32, D2): the text for every state of the report's loader,
// and the released state's props for CultureScanScores, from CLAUDE.md's reference draw.
import { test } from "node:test";
import assert from "node:assert/strict";
import { scanCardFromLoad } from "./scan-card.ts";
import { reportLoadFromAggregate, type ReportLoad } from "./load.ts";
import { DIMENSIONS, computeReportStats, type CultureScanAggregate } from "./stats.ts";
import { scoreRows } from "../culture-scan-scores.ts";
import { fallbackItems, generateRows, setSeed } from "../../../scripts/seed-synthetic-culture-scan.ts";

const SURVEY = { id: "ec3b0a3a-1e4b-4f47-bc50-de5b2832e60f", name: "School Culture Scan", wave: 1 };

function released(syntheticN: number): ReportLoad {
  const agg: CultureScanAggregate = {
    status: "released",
    n: 40,
    dropped: 0,
    synthetic_n: syntheticN,
    headcount: 53,
    floor: 32,
    dimensions: DIMENSIONS.map((d, i) => ({ dimension: d, items: 5, mean: 3 + i * 0.5, sd: 1 })),
    covariance: DIMENSIONS.map((_, i) => DIMENSIONS.map((_, j) => (i === j ? 1 : 0.3))),
  };
  return reportLoadFromAggregate(agg, SURVEY);
}

test("no survey", () => {
  assert.deepEqual(scanCardFromLoad({ status: "no-survey" }), {
    kind: "message",
    label: null,
    text: "No Culture Scan yet",
  });
});

test("open: the count so far, singular and plural", () => {
  assert.deepEqual(scanCardFromLoad({ status: "open", survey: SURVEY, n: 12 }), {
    kind: "message",
    label: "School Culture Scan · wave 1",
    text: "Open, 12 responses so far",
  });
  assert.equal(
    (scanCardFromLoad({ status: "open", survey: SURVEY, n: 1 }) as { text: string }).text,
    "Open, 1 response so far"
  );
  assert.equal(
    (scanCardFromLoad({ status: "open", survey: SURVEY, n: 0 }) as { text: string }).text,
    "Open, 0 responses so far"
  );
});

test("below the floor: n of floor", () => {
  assert.deepEqual(scanCardFromLoad({ status: "below-floor", survey: SURVEY, n: 7, floor: 32 }), {
    kind: "message",
    label: "School Culture Scan · wave 1",
    text: "Closed below the floor: 7 of 32 needed",
  });
});

test("misconfigured: one neutral line, never the database's message", () => {
  const card = scanCardFromLoad({ status: "misconfigured", message: "Apply script 023" });
  assert.equal(card.kind, "message");
  assert.equal(card.label, null);
  assert.doesNotMatch((card as { text: string }).text, /023/);
});

test("released: the four means, n, the wave and the demo-data note", () => {
  const card = scanCardFromLoad(released(1300));
  assert.equal(card.kind, "scores");
  if (card.kind !== "scores") return;
  assert.equal(card.label, "School Culture Scan · wave 1");
  assert.deepEqual(card.scores, {
    means: { structural: 3, relational: 3.5, cognitive: 4, efficacy: 4.5 },
    n: 40,
    wave: 1,
    demoData: true,
  });
  const real = scanCardFromLoad(released(0));
  assert.equal(real.kind === "scores" && real.scores.demoData, false);
});

test("released with no wave: wave is null", () => {
  const agg = released(0);
  if (agg.status !== "ok") throw new Error("expected ok");
  const card = scanCardFromLoad({ ...agg, survey: { ...SURVEY, wave: null } });
  assert.equal(card.kind === "scores" && card.scores.wave, null);
  assert.equal(card.label, "School Culture Scan");
});

test("the demo's reference draw: efficacy first, one decimal, as /report shows them", () => {
  setSeed(2568);
  const items = fallbackItems();
  const stats = computeReportStats(generateRows(items, 50).rows, items);
  const card = scanCardFromLoad({ status: "ok", stats, survey: SURVEY, includesSynthetic: true });
  assert.equal(card.kind, "scores");
  if (card.kind !== "scores") return;
  assert.deepEqual(
    scoreRows(card.scores.means).map((r) => [r.dimension, r.text, r.lead]),
    [
      ["efficacy", "4.5", true],
      ["structural", "3.1", false],
      ["relational", "4.6", false],
      ["cognitive", "4.5", false],
    ]
  );
  assert.equal(card.scores.n, 50);
});
