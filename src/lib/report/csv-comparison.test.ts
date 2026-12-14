// Run with `npm test`. The CSV's comparison section (S4, task 36). csv.test.ts is unchanged: without a comparison
// the file is exactly what it was.
import { test } from "node:test";
import assert from "node:assert/strict";
import { reportCsv, type ReportCsvMeta } from "./csv.ts";
import { compareWaves } from "./compare.ts";
import { computeReportStats } from "./stats.ts";
import { fallbackItems, generateWave, WAVES } from "../../../scripts/seed-synthetic-culture-scan.ts";

const items = fallbackItems();
const wave1 = computeReportStats(generateWave(items, WAVES[1]).rows, items);
const wave2 = computeReportStats(generateWave(items, WAVES[2]).rows, items);
const S1 = { id: "s1", name: "School Culture Scan", wave: 1 };
const S2 = { id: "s2", name: "School Culture Scan", wave: 2 };
const META: ReportCsvMeta = { survey: "School Culture Scan", wave: 2, includesSynthetic: true };
const comparison = compareWaves({ survey: S1, stats: wave1 }, { survey: S2, stats: wave2 });

test("no comparison (absent or null): the file is the three sections, unchanged", () => {
  const plain = reportCsv(wave2, META);
  assert.equal(reportCsv(wave2, META, null), plain);
  assert.equal(reportCsv(wave2, META, undefined), plain);
  assert.equal(plain.split("\r\n").filter((l) => l === "").length, 3);
});

test("with a comparison: every earlier row as it was, then the comparison section", () => {
  const plain = reportCsv(wave2, META);
  const full = reportCsv(wave2, META, comparison);
  assert.ok(full.startsWith(plain));
  assert.equal(
    full.slice(plain.length),
    [
      "",
      "dimension,earlier_wave,earlier_mean,later_wave,later_mean,difference,standard_error,change",
      "structural,1,3.100,2,3.612,0.512,0.224,up",
      "relational,1,4.613,2,4.708,0.094,0.199,within noise",
      "cognitive,1,4.517,2,4.471,-0.046,0.199,within noise",
      "efficacy,1,4.536,2,4.583,0.047,0.223,within noise",
      "",
    ].join("\r\n")
  );
});
