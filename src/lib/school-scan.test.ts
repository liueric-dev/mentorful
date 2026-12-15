// Run with `npm test` (Node's built-in test runner; no packages needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSchoolScan, schoolScanProps, schoolScanTitle, unreleasedWaveAfter } from "./school-scan.ts";

// school_culture_scan() for the demo's wave 1 (script 039), as the database returns it.
const WAVE1 = {
  survey_id: "ec3b0a3a-1e4b-4f47-bc50-de5b2832e60f",
  wave: 1,
  n: 50,
  synthetic_n: 50,
  dimensions: [
    { dimension: "structural", mean: 3.1000000000000005 },
    { dimension: "relational", mean: 4.613333333333332 },
    { dimension: "cognitive", mean: 4.52 },
    { dimension: "efficacy", mean: 4.536 },
  ],
};

test("a released survey maps onto the component's props", () => {
  const scan = parseSchoolScan(WAVE1);
  assert.ok(scan);
  assert.deepEqual(schoolScanProps(scan), {
    means: { structural: 3.1000000000000005, relational: 4.613333333333332, cognitive: 4.52, efficacy: 4.536 },
    n: 50,
    wave: 1,
    demoData: true,
  });
  assert.equal(scan.surveyId, WAVE1.survey_id);
  assert.equal(schoolScanTitle(scan), "Your school's Culture Scan, wave 1");
});

test("no synthetic respondents: no demo-data note", () => {
  const scan = parseSchoolScan({ ...WAVE1, synthetic_n: 0 });
  assert.ok(scan);
  assert.equal(schoolScanProps(scan).demoData, false);
});

test("a survey with no wave: the title leaves it out", () => {
  const scan = parseSchoolScan({ ...WAVE1, wave: null });
  assert.ok(scan);
  assert.equal(scan.wave, null);
  assert.equal(schoolScanProps(scan).wave, null);
  assert.equal(schoolScanTitle(scan), "Your school's Culture Scan");
});

test("dimensions in any order map by name", () => {
  const scan = parseSchoolScan({ ...WAVE1, dimensions: [...WAVE1.dimensions].reverse() });
  assert.ok(scan);
  assert.equal(scan.means.efficacy, 4.536);
  assert.equal(scan.means.structural, 3.1000000000000005);
});

test("nothing released (null), or no answer at all: nothing to show", () => {
  assert.equal(parseSchoolScan(null), null);
  assert.equal(parseSchoolScan(undefined), null);
  assert.equal(parseSchoolScan("null"), null);
  assert.equal(parseSchoolScan([]), null);
});

test("a malformed answer shows nothing rather than a wrong number", () => {
  const dims = WAVE1.dimensions;
  const bad: unknown[] = [
    { ...WAVE1, survey_id: undefined },
    { ...WAVE1, n: "50" },
    { ...WAVE1, n: -1 },
    { ...WAVE1, synthetic_n: undefined },
    { ...WAVE1, wave: "1" },
    { ...WAVE1, dimensions: undefined },
    { ...WAVE1, dimensions: dims.slice(0, 3) },
    { ...WAVE1, dimensions: [...dims.slice(0, 3), { dimension: "CLASSROOM", mean: 4 }] },
    { ...WAVE1, dimensions: [...dims.slice(0, 3), { dimension: "efficacy", mean: null }] },
    { ...WAVE1, dimensions: [...dims.slice(0, 3), { dimension: "efficacy", mean: Number.NaN }] },
    { ...WAVE1, dimensions: [...dims.slice(0, 3), null] },
  ];
  for (const b of bad) assert.equal(parseSchoolScan(b), null, JSON.stringify(b));
});

test("unreleasedWaveAfter: a wave closed after the released one, without a result", () => {
  const now = new Date("2026-12-14T00:00:00Z");
  const w1 = { id: "w1", wave: 1, status: "closed", closes_at: "2025-07-20T16:40:00Z", created_at: "2025-06-01T00:00:00Z" };
  const w2 = { id: "w2", wave: 2, status: "closed", closes_at: "2025-11-20T17:00:00Z", created_at: "2025-10-05T13:00:00Z" };
  const w3open = { id: "w3", wave: 3, status: "active", closes_at: null, created_at: "2026-12-01T00:00:00Z" };
  const w3closed = { ...w3open, status: "closed" };
  // The demo: wave 2 is the released one, wave 3 is open.
  assert.equal(unreleasedWaveAfter([w1, w2, w3open], "w2", now), null);
  // Wave 3 closed under the floor: wave 2 is still what's shown.
  assert.equal(unreleasedWaveAfter([w1, w2, w3closed], "w2", now), 3);
  // A close date in the past closes it too (023's rule).
  assert.equal(unreleasedWaveAfter([w1, w2, { ...w3open, closes_at: "2026-12-10T00:00:00Z" }], "w2", now), 3);
  // Nothing released: the newest closed wave.
  assert.equal(unreleasedWaveAfter([w1, w2], null, now), 2);
  assert.equal(unreleasedWaveAfter([w3open], null, now), null);
  assert.equal(unreleasedWaveAfter([], null, now), null);
});
