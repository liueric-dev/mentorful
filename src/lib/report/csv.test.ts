// Run with `npm test`. The report's CSV export (S5): the reference numbers, the file's shape, quoting and the
// formula guard, a null covariance, and the byte order mark on the downloaded file only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CSV_BOM, csvFileText, reportCsv, reportCsvFilename, type ReportCsvMeta } from "./csv.ts";
import { computeReportStats, type ReportStats } from "./stats.ts";
import { fallbackItems, generateRows, setSeed } from "../../../scripts/seed-synthetic-culture-scan.ts";

/** The demo's synthetic draw: CLAUDE.md's reference output (n 50, means 3.10 / 4.61 / 4.52 / 4.54). */
function referenceStats(): ReportStats {
  setSeed(2568);
  const items = fallbackItems();
  const { rows } = generateRows(items, 50);
  return computeReportStats(rows, items);
}

const META: ReportCsvMeta = { survey: "School Culture Scan", wave: 1, includesSynthetic: true };

test("the reference numbers, section by section", () => {
  assert.equal(
    reportCsv(referenceStats(), META),
    [
      "survey,wave,respondents,dropped,includes_demo_data",
      "School Culture Scan,1,50,0,true",
      "",
      "dimension,items,mean,sd",
      "structural,6,3.100,1.109",
      "relational,9,4.613,0.987",
      "cognitive,6,4.517,0.937",
      "efficacy,5,4.536,1.081",
      "",
      "dimension_a,dimension_b,correlation,partial_correlation",
      "structural,relational,0.412,0.280",
      "structural,cognitive,0.312,0.094",
      "structural,efficacy,0.260,-0.036",
      "relational,cognitive,0.603,0.329",
      "relational,efficacy,0.644,0.447",
      "cognitive,efficacy,0.575,0.308",
      "",
    ].join("\r\n")
  );
});

test("the means match CLAUDE.md's reference at two decimals", () => {
  const lines = reportCsv(referenceStats(), META).split("\r\n");
  const means = lines.slice(4, 8).map((l) => Number(l.split(",")[2]).toFixed(2));
  assert.deepEqual(means, ["3.10", "4.61", "4.52", "4.54"]);
});

test("CRLF line ends only, one blank row between sections", () => {
  const csv = reportCsv(referenceStats(), META);
  assert.doesNotMatch(csv.replace(/\r\n/g, ""), /[\r\n]/);
  assert.ok(csv.endsWith("\r\n"));
  const lines = csv.split("\r\n");
  assert.deepEqual(
    lines.map((l, i) => (l === "" ? i : -1)).filter((i) => i >= 0),
    [2, 8, lines.length - 1]
  );
});

test("text fields are quoted per RFC 4180", () => {
  const first = (survey: string) => reportCsv(referenceStats(), { ...META, survey }).split("\r\n")[1];
  assert.equal(first('Scan, "Spring"'), '"Scan, ""Spring""",1,50,0,true');
  assert.equal(first("Line one\nline two"), '"Line one\nline two",1,50,0,true');
  assert.equal(first("Plain name"), "Plain name,1,50,0,true");
});

test("a text field starting with = + - @ gets a leading quote; numbers do not", () => {
  const first = (survey: string) => reportCsv(referenceStats(), { ...META, survey }).split("\r\n")[1].split(",")[0];
  assert.equal(first("=1+1"), "'=1+1");
  assert.equal(first("+1"), "'+1");
  assert.equal(first("-x"), "'-x");
  assert.equal(first("@cmd"), "'@cmd");
  assert.equal(
    reportCsv(referenceStats(), { ...META, survey: '=HYPERLINK("x")' }).split("\r\n")[1],
    '"\'=HYPERLINK(""x"")",1,50,0,true'
  );
  // A negative partial stays a number.
  assert.match(reportCsv(referenceStats(), META), /\r\nstructural,efficacy,0\.260,-0\.036\r\n/);
});

test("a null covariance leaves both pair columns empty, the six rows kept", () => {
  const csv = reportCsv({ ...referenceStats(), correlation: null, partial: null }, META);
  const pairs = csv.split("\r\n").slice(10, 16);
  assert.deepEqual(pairs, [
    "structural,relational,,",
    "structural,cognitive,,",
    "structural,efficacy,,",
    "relational,cognitive,,",
    "relational,efficacy,,",
    "cognitive,efficacy,,",
  ]);
});

test("no wave and no demo data", () => {
  const csv = reportCsv(referenceStats(), { survey: "Scan", wave: null, includesSynthetic: false });
  assert.equal(csv.split("\r\n")[1], "Scan,,50,0,false");
});

test("a value that rounds to zero is never -0.000", () => {
  const stats = referenceStats();
  const partial = stats.partial.map((r) => [...r]);
  partial[0][1] = -0.0001;
  assert.match(reportCsv({ ...stats, partial }, META), /\r\nstructural,relational,0\.412,0\.000\r\n/);
});

test("the byte order mark is on the downloaded file only", () => {
  const csv = reportCsv(referenceStats(), META);
  assert.ok(!csv.startsWith(CSV_BOM));
  assert.equal(CSV_BOM, "\uFEFF");
  assert.equal(csvFileText(csv), "\uFEFF" + csv);
});

test("file names", () => {
  assert.equal(reportCsvFilename(1), "culture-scan-wave-1.csv");
  assert.equal(reportCsvFilename(2), "culture-scan-wave-2.csv");
  assert.equal(reportCsvFilename(null), "culture-scan.csv");
});
