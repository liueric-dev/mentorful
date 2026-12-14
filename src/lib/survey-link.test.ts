// Run with `npm test` (Node's built-in test runner; no packages needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import { completedKey, isSurveyId, LEGACY_SURVEY_KEYS, pickOpenSurvey, progressKey } from "./survey-link.ts";
import { DEMO_SURVEY_BASELINE_ID, DEMO_SURVEY_FOLLOW_UP_ID, DEMO_SURVEY_OPEN_ID } from "./demo.ts";
import { chooseReportSurvey } from "./report/load.ts";

const now = new Date("2026-12-13T12:00:00Z");
const ID1 = "ec3b0a3a-1e4b-4f47-bc50-de5b2832e60f";
const ID2 = "d3300000-0000-4000-8000-000000000301";

test("a survey id is a uuid", () => {
  assert.equal(isSurveyId(ID1), true);
  assert.equal(isSurveyId(ID2.toUpperCase()), true);
  for (const bad of ["", "complete", "123", `${ID1}x`, ` ${ID1}`, null, undefined, 42]) {
    assert.equal(isSurveyId(bad), false, String(bad));
  }
});

test("progress and completion are kept per survey", () => {
  assert.equal(progressKey(ID2), `mentorful:culture-scan-v2:${ID2}:progress`);
  assert.equal(completedKey(ID2), `mentorful:culture-scan-v2:${ID2}:completed`);
  assert.notEqual(completedKey(ID1), completedKey(ID2));
});

test("the old keys, v1 and un-keyed v2, are the ones cleared", () => {
  assert.deepEqual([...LEGACY_SURVEY_KEYS], [
    "mentorful:culture-scan:progress",
    "mentorful:culture-scan:completed",
    "mentorful:culture-scan-v2:progress",
    "mentorful:culture-scan-v2:completed",
  ]);
  assert.equal((LEGACY_SURVEY_KEYS as readonly string[]).includes(completedKey(ID2)), false);
});

const row = (id: string, wave: number | null, status: string | null, closes_at: string | null, created_at = "2026-01-01T00:00:00Z") => ({
  id,
  wave,
  status,
  closes_at,
  created_at,
});

test("the demo's surveys: waves 1 and 2 closed, wave 3 open, so the card links to wave 3 and the report shows wave 2", () => {
  const surveys = [
    row(DEMO_SURVEY_BASELINE_ID, 1, "closed", "2026-07-20T16:40:34Z", "2026-07-20T16:40:34Z"),
    row(DEMO_SURVEY_FOLLOW_UP_ID, 2, "closed", "2026-11-20T17:00:00Z", "2026-10-05T13:00:00Z"),
    row(DEMO_SURVEY_OPEN_ID, 3, "active", null, "2026-12-13T00:00:00Z"),
  ];
  assert.equal(DEMO_SURVEY_OPEN_ID, ID2, "the open survey keeps the id wave 2 had");
  assert.equal(pickOpenSurvey(surveys, now)?.id, DEMO_SURVEY_OPEN_ID);
  assert.equal(chooseReportSurvey(surveys.map((s) => ({ ...s, name: "School Culture Scan" })), now)?.id, DEMO_SURVEY_FOLLOW_UP_ID);
});

test("closed by status or by a past close date; open with a future close date or a draft", () => {
  assert.equal(pickOpenSurvey([row("a", 3, "closed", null)], now), null);
  assert.equal(pickOpenSurvey([row("a", 3, "active", "2026-12-13T12:00:00Z")], now), null);
  assert.equal(pickOpenSurvey([row("a", 3, "active", "2026-12-14T00:00:00Z")], now)?.id, "a");
  assert.equal(pickOpenSurvey([row("a", 3, "draft", null)], now)?.id, "a");
});

test("the newest open survey by wave, then by creation; no wave sorts last", () => {
  const surveys = [
    row("w1", 1, "active", null),
    row("w3", 3, "closed", null),
    row("w2-old", 2, "active", null, "2026-01-01T00:00:00Z"),
    row("w2-new", 2, "active", null, "2026-02-01T00:00:00Z"),
    row("none", null, "active", null, "2026-03-01T00:00:00Z"),
  ];
  assert.equal(pickOpenSurvey(surveys, now)?.id, "w2-new");
  assert.equal(pickOpenSurvey([row("none", null, "active", null), row("w1", 1, "active", null)], now)?.id, "w1");
});

test("no surveys, no open survey", () => {
  assert.equal(pickOpenSurvey([], now), null);
});
