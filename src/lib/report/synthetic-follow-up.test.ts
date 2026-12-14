// Run with `npm test`. The synthetic Culture Scan generator (scripts/seed-synthetic-culture-scan.ts; task 34):
// wave 1's numbers must never move (CLAUDE.md's reference output, the live wave 1 rows), and the follow-up's
// rows are fixed, so the SQL scripts/local-db.sh loads is exactly what `npm run synthetic:follow-up` writes on
// live. No database: the generator is pure given its seed.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canonicalItems,
  fallbackItems,
  followUpRespondent,
  followUpSql,
  generateWave,
  WAVES,
} from "../../../scripts/seed-synthetic-culture-scan.ts";
import { DEMO_SCHOOL_ID, DEMO_SURVEY_BASELINE_ID, DEMO_SURVEY_FOLLOW_UP_ID } from "../demo.ts";
import {
  correlationMatrix,
  DIMENSIONS,
  dimensionScores,
  mean,
  partialCorrelationMatrix,
  sd,
  type ReportItem,
} from "./stats.ts";

function summary(rows: Array<{ respondent: string; item_id: string; scored_value: number }>, items: ReportItem[]) {
  const { scores, respondents, dropped } = dimensionScores(rows, items);
  const corr = correlationMatrix(scores);
  const partial = partialCorrelationMatrix(corr);
  const f = (x: number) => x.toFixed(3);
  return {
    n: respondents.length,
    dropped: dropped.length,
    means: DIMENSIONS.map((d) => f(mean(scores[d]))).join(" "),
    sds: DIMENSIONS.map((d) => f(sd(scores[d]))).join(" "),
    // s-r s-c s-e r-c r-e c-e
    raw: [corr[0][1], corr[0][2], corr[0][3], corr[1][2], corr[1][3], corr[2][3]].map(f).join(" "),
    partial: [partial[0][1], partial[0][2], partial[0][3], partial[1][2], partial[1][3], partial[2][3]].map(f).join(" "),
  };
}

test("wave 1's generated numbers are CLAUDE.md's reference output, unchanged", () => {
  assert.equal(WAVES[1].surveyId, DEMO_SURVEY_BASELINE_ID);
  assert.equal(WAVES[1].seed, 2568);
  assert.equal(WAVES[1].fixed, null);
  const items = fallbackItems();
  assert.deepEqual(summary(generateWave(items, WAVES[1]).rows, items), {
    n: 50,
    dropped: 0,
    means: "3.100 4.613 4.517 4.536",
    sds: "1.109 0.987 0.937 1.081",
    raw: "0.412 0.312 0.260 0.603 0.644 0.575",
    partial: "0.280 0.094 -0.036 0.329 0.447 0.308",
  });
});

test("wave 1's rows keep their shape: random respondents, no created_at", () => {
  const items = fallbackItems();
  const { rows } = generateWave(items, WAVES[1]);
  assert.deepEqual(Object.keys(rows[0]).sort(), [
    "item_id",
    "raw_value",
    "respondent",
    "school_id",
    "scored_value",
    "survey_id",
    "synthetic",
  ]);
  assert.notEqual(rows[0].respondent, generateWave(items, WAVES[1]).rows[0].respondent);
});

test("the follow-up's reference numbers (seed 1625, 46 respondents)", () => {
  assert.equal(WAVES[2].surveyId, DEMO_SURVEY_FOLLOW_UP_ID);
  assert.equal(WAVES[2].seed, 1625);
  assert.equal(WAVES[2].n, 46);
  const items = fallbackItems();
  assert.deepEqual(summary(generateWave(items, WAVES[2]).rows, items), {
    n: 46,
    dropped: 0,
    means: "3.612 4.708 4.471 4.583",
    sds: "1.081 0.964 1.009 1.103",
    raw: "0.418 0.319 0.248 0.602 0.541 0.591",
    partial: "0.288 0.089 -0.008 0.371 0.278 0.393",
  });
});

test("structural's rise clears twice its standard error by more than .05; the rest is within noise", () => {
  const items = fallbackItems();
  const s1 = dimensionScores(generateWave(items, WAVES[1]).rows, items).scores;
  const s2 = dimensionScores(generateWave(items, WAVES[2]).rows, items).scores;
  const diff = (d: (typeof DIMENSIONS)[number]) => mean(s2[d]) - mean(s1[d]);
  const twoSe = (d: (typeof DIMENSIONS)[number]) =>
    2 * Math.sqrt(sd(s1[d]) ** 2 / s1[d].length + sd(s2[d]) ** 2 / s2[d].length);
  assert.ok(diff("structural") > twoSe("structural") + 0.05);
  for (const d of ["relational", "efficacy"] as const) assert.ok(diff(d) > 0 && diff(d) < twoSe(d), d);
  assert.ok(Math.abs(diff("cognitive")) < 0.1);
});

test("the follow-up's rows are fixed, and the canonical items give the same values as the dry run", () => {
  const canon = canonicalItems();
  const fallback = fallbackItems();
  assert.deepEqual(
    canon.map((i) => [i.position, i.dimension, i.reverse]),
    fallback.map((i) => [i.position, i.dimension, i.reverse])
  );
  const a = generateWave(canon, WAVES[2]).rows;
  const b = generateWave(fallback, WAVES[2]).rows;
  assert.equal(a.length, 46 * 26);
  assert.deepEqual(
    a.map((r) => [r.respondent, r.raw_value, r.scored_value, r.created_at]),
    b.map((r) => [r.respondent, r.raw_value, r.scored_value, r.created_at])
  );
  assert.equal(a[0].respondent, followUpRespondent(0));
  assert.equal(a.at(-1)!.respondent, "d3300000-0302-4000-8000-000000000046");
  assert.ok(a.every((r) => r.survey_id === DEMO_SURVEY_FOLLOW_UP_ID && r.school_id === DEMO_SCHOOL_ID));
});

test("--sql prints exactly the generated rows, the same every time", () => {
  const sql = followUpSql();
  assert.equal(sql, followUpSql());
  const rows = generateWave(canonicalItems(), WAVES[2]).rows;
  const printed = [...sql.matchAll(/^  \('([^']+)', '([^']+)', '([^']+)', '([^']+)', (\d), (\d), true, '([^']+)'\)[,;]$/gm)];
  assert.equal(printed.length, rows.length);
  printed.forEach((m, i) => {
    const r = rows[i];
    assert.deepEqual(m.slice(1), [
      r.survey_id,
      r.school_id,
      r.respondent,
      r.item_id,
      String(r.raw_value),
      String(r.scored_value),
      r.created_at,
    ]);
  });
  assert.match(sql, /^begin;$/m);
  assert.match(sql, /^commit;$/m);
});
