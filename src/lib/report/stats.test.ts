// Run with `npm test` (Node's built-in test runner; no packages needed).
//
// /report builds its numbers from the database's totals (culture_scan_aggregate, script 022); the scripts build
// them from raw rows. This holds the two paths to 1e-9 of each other on the synthetic generator's output, with
// the SQL's arithmetic mirrored here in TypeScript (written independently of dimensionScores).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DIMENSIONS,
  computeReportStats,
  correlationFromCovariance,
  reportStatsFromAggregate,
  type CultureScanAggregate,
  type ReportItem,
  type ReportStats,
} from "./stats.ts";
import { fallbackItems, generateRows, setSeed } from "../../../scripts/seed-synthetic-culture-scan.ts";

type Row = { respondent: string; item_id: string; scored_value: number; synthetic: boolean };

/**
 * What 022 computes, step for step: group, listwise drop, avg, stddev_samp, covar_samp. Returned as 023 does
 * for a closed survey at or above its floor (status released; headcount and floor are not part of the math).
 */
function sqlMirror(rows: Row[], items: ReportItem[]): CultureScanAggregate {
  const dimOf = new Map(items.map((i) => [i.id, i.dimension]));
  // per: (respondent, dimension) -> scores and synthetic flag, answers to unknown items ignored.
  const per = new Map<string, Map<string, { sum: number; count: number; synthetic: boolean }>>();
  for (const r of rows) {
    const d = dimOf.get(r.item_id);
    if (!d) continue;
    const byDim = per.get(r.respondent) ?? new Map();
    per.set(r.respondent, byDim);
    const cell = byDim.get(d) ?? { sum: 0, count: 0, synthetic: false };
    cell.sum += r.scored_value;
    cell.count += 1;
    cell.synthetic ||= r.synthetic;
    byDim.set(d, cell);
  }

  const complete: number[][] = []; // one row of 4 scores per complete respondent
  let dropped = 0;
  let syntheticN = 0;
  for (const byDim of per.values()) {
    if (byDim.size < DIMENSIONS.length) {
      dropped++;
      continue;
    }
    complete.push(DIMENSIONS.map((d) => byDim.get(d)!.sum / byDim.get(d)!.count));
    if ([...byDim.values()].some((c) => c.synthetic)) syntheticN++;
  }

  const n = complete.length;
  const means = DIMENSIONS.map((_, i) => complete.reduce((a, s) => a + s[i], 0) / n);
  const covariance = DIMENSIONS.map((_, i) =>
    DIMENSIONS.map(
      (_, j) => complete.reduce((a, s) => a + (s[i] - means[i]) * (s[j] - means[j]), 0) / (n - 1)
    )
  );

  return {
    status: "released",
    n,
    dropped,
    synthetic_n: syntheticN,
    headcount: n,
    floor: 30,
    dimensions: DIMENSIONS.map((d, i) => ({
      dimension: d,
      items: items.filter((it) => it.dimension === d).length,
      mean: means[i],
      sd: Math.sqrt(covariance[i][i]),
    })),
    covariance,
  };
}

function assertClose(a: ReportStats, b: ReportStats, tol = 1e-9) {
  const walk = (x: unknown, y: unknown, path: string) => {
    if (typeof x === "number" && typeof y === "number") {
      assert.ok(Math.abs(x - y) <= tol, `${path}: ${x} vs ${y}`);
    } else if (x && typeof x === "object") {
      assert.ok(y && typeof y === "object", `${path}: shape differs`);
      const keys = Object.keys(x as object);
      assert.deepEqual(keys.sort(), Object.keys(y as object).sort(), `${path}: keys differ`);
      for (const k of keys) {
        walk((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k], `${path}.${k}`);
      }
    } else {
      assert.equal(x, y, path);
    }
  };
  walk(a, b, "stats");
}

function syntheticRows(seed: number, n: number): { rows: Row[]; items: ReportItem[] } {
  setSeed(seed);
  const items = fallbackItems();
  const { rows } = generateRows(items, n);
  return { rows, items };
}

test("the aggregate path matches the row path on the demo's synthetic draw (seed 2568, n 50)", () => {
  const { rows, items } = syntheticRows(2568, 50);
  const agg = sqlMirror(rows, items);
  assert.equal(agg.n, 50);
  assert.equal(agg.dropped, 0);
  assert.equal(agg.synthetic_n, 50);
  assertClose(reportStatsFromAggregate(agg), computeReportStats(rows, items));
});

test("both paths drop the same partial respondents and ignore unknown items", () => {
  const { rows, items } = syntheticRows(7, 40);
  const respondents = [...new Set(rows.map((r) => r.respondent))];
  const efficacy = new Set(items.filter((i) => i.dimension === "efficacy").map((i) => i.id));
  const structural = items.find((i) => i.dimension === "structural")!.id;
  const trimmed = rows
    // two respondents skip every efficacy item: dropped
    .filter((r) => !(efficacy.has(r.item_id) && respondents.slice(0, 2).includes(r.respondent)))
    // one respondent skips a single structural item: still complete
    .filter((r) => !(r.item_id === structural && r.respondent === respondents[2]))
    // a few real answers mixed in, and answers to an item that is not active
    .map((r, i) => (r.respondent === respondents[3] ? { ...r, synthetic: i % 2 === 0 } : r))
    .concat([{ respondent: respondents[4], item_id: "retired-item", scored_value: 6, synthetic: true }]);

  const agg = sqlMirror(trimmed, items);
  assert.equal(agg.n, 38);
  assert.equal(agg.dropped, 2);
  assertClose(reportStatsFromAggregate(agg), computeReportStats(trimmed, items));
  assert.equal(reportStatsFromAggregate(agg).droppedCount, 2);
});

test("synthetic_n counts complete respondents with any synthetic answer", () => {
  const { rows, items } = syntheticRows(11, 10);
  const real = new Set([...new Set(rows.map((r) => r.respondent))].slice(0, 4));
  const mixed = rows.map((r) => (real.has(r.respondent) ? { ...r, synthetic: false } : r));
  assert.equal(sqlMirror(mixed, items).synthetic_n, 6);
});

test("correlation from covariance has a unit diagonal and is symmetric", () => {
  const c = correlationFromCovariance([
    [4, 2],
    [2, 9],
  ]);
  assert.deepEqual(c, [
    [1, 2 / 6],
    [2 / 6, 1],
  ]);
});

test("an aggregate in the wrong order, too small, or with missing numbers is refused", () => {
  const { rows, items } = syntheticRows(3, 20);
  const agg = sqlMirror(rows, items);
  assert.throws(
    () => reportStatsFromAggregate({ ...agg, dimensions: [...agg.dimensions!].reverse() }),
    /Unexpected dimensions/
  );
  assert.throws(() => reportStatsFromAggregate({ ...agg, n: 2 }), /at least 3/);
  const holes = agg.covariance!.map((row) => [...row]);
  holes[1][2] = null;
  assert.throws(() => reportStatsFromAggregate({ ...agg, covariance: holes }), /not a number/);
});

test("only a released aggregate reaches the math", () => {
  const { rows, items } = syntheticRows(3, 20);
  const agg = sqlMirror(rows, items);
  assert.throws(() => reportStatsFromAggregate({ ...agg, status: "open" }), /released/);
  assert.throws(() => reportStatsFromAggregate({ ...agg, status: "below-floor" }), /released/);
});
