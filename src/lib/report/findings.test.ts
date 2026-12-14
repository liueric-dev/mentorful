// Run with `npm test`. The report's headline (S3): the efficacy score leads, worded from the numbers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { efficacyHeadline } from "./findings.ts";
import { DIMENSIONS, computeReportStats, type Dimension, type ReportStats } from "./stats.ts";
import { fallbackItems, generateRows, setSeed } from "../../../scripts/seed-synthetic-culture-scan.ts";

/** The demo's synthetic draw: CLAUDE.md's reference output (means 3.10 / 4.61 / 4.52 / 4.54, n 50). */
function referenceStats(): ReportStats {
  setSeed(2568);
  const items = fallbackItems();
  const { rows } = generateRows(items, 50);
  return computeReportStats(rows, items);
}

/** Only the means and n matter to the headline. */
function withMeans(means: Record<Dimension, number>, n = 40): ReportStats {
  const stats = referenceStats();
  const dimensions = { ...stats.dimensions };
  for (const d of DIMENSIONS) dimensions[d] = { ...dimensions[d], mean: means[d] };
  return { ...stats, n, dimensions };
}

test("the reference numbers: efficacy 4.5, second, 0.1 below Relational", () => {
  const h = efficacyHeadline(referenceStats());
  assert.equal(h.headline, "Collective efficacy 4.5 of 6");
  assert.equal(h.sentence, "Collective efficacy 4.5 of 6 (n 50): second of the four dimensions, 0.1 below Relational.");
  assert.equal(h.rank, 2);
});

test("the number shown is efficacy's mean, never an average of the four", () => {
  const stats = withMeans({ structural: 2.0, relational: 2.0, cognitive: 2.0, efficacy: 5.4 });
  const h = efficacyHeadline(stats);
  assert.equal(h.score, 5.4);
  assert.match(h.headline, /5\.4 of 6/);
  assert.doesNotMatch(h.headline, /2\.9/); // the average of the four
});

test("the clause follows efficacy's place among the four", () => {
  assert.equal(
    efficacyHeadline(withMeans({ structural: 3.1, relational: 4.2, cognitive: 4.0, efficacy: 4.8 })).sentence,
    "Collective efficacy 4.8 of 6 (n 40): the highest of the four dimensions, 0.6 above Relational."
  );
  assert.equal(
    efficacyHeadline(withMeans({ structural: 3.1, relational: 4.6, cognitive: 4.4, efficacy: 3.9 })).sentence,
    "Collective efficacy 3.9 of 6 (n 40): third of the four dimensions, 0.7 below Relational."
  );
  assert.equal(
    efficacyHeadline(withMeans({ structural: 3.4, relational: 4.6, cognitive: 4.4, efficacy: 2.9 })).sentence,
    "Collective efficacy 2.9 of 6 (n 40): the lowest of the four dimensions, 1.7 below Relational."
  );
});

test("developmental wording: no ratings", () => {
  const { sentence } = efficacyHeadline(referenceStats());
  assert.doesNotMatch(sentence.toLowerCase(), /\b(good|bad|poor|excellent|fail|grade)\b/);
});
