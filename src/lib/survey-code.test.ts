// Run with `npm test` (Node's built-in test runner; no packages needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildAnswers,
  CODE_USED_MESSAGE,
  isSurveyCode,
  isToken,
  pathFromLink,
  readHashParam,
  submitErrorMessage,
  submitOutcome,
  SURVEY_CLOSED_MESSAGE,
  surveyCodePath,
} from "./survey-code.ts";

const TOKEN = "ab".repeat(32);
const CODE = "0f".repeat(64);
const SURVEY = "d3300000-0000-4000-8000-000000000301";

test("readHashParam reads the part after #, with or without the #", () => {
  assert.equal(readHashParam(`#t=${TOKEN}`, "t"), TOKEN);
  assert.equal(readHashParam(`code=${CODE}`, "code"), CODE);
  assert.equal(readHashParam(`#x=1&code=${CODE}`, "code"), CODE);
  assert.equal(readHashParam("#t=", "t"), null);
  assert.equal(readHashParam("", "t"), null);
  assert.equal(readHashParam("#code=abc", "t"), null);
});

test("isToken and isSurveyCode take only lowercase hex of the right length", () => {
  assert.equal(isToken(TOKEN), true);
  assert.equal(isToken(TOKEN.toUpperCase()), false);
  assert.equal(isToken(TOKEN.slice(1)), false);
  assert.equal(isToken(CODE), false);
  assert.equal(isToken(null), false);
  assert.equal(isSurveyCode(CODE), true);
  assert.equal(isSurveyCode(CODE + "0"), false);
  assert.equal(isSurveyCode("zz".repeat(64)), false);
  assert.equal(isSurveyCode(TOKEN), false);
});

test("surveyCodePath puts the code after #, never in the query string", () => {
  const path = surveyCodePath(SURVEY, CODE);
  assert.equal(path, `/survey/${SURVEY}#code=${CODE}`);
  assert.equal(path.includes("?"), false);
});

test("pathFromLink takes survey_link_for's one row, and nothing else", () => {
  assert.equal(pathFromLink([{ survey_id: SURVEY, code: CODE }]), `/survey/${SURVEY}#code=${CODE}`);
  assert.equal(pathFromLink({ survey_id: SURVEY, code: CODE }), `/survey/${SURVEY}#code=${CODE}`);
  assert.equal(pathFromLink([]), null);
  assert.equal(pathFromLink(null), null);
  assert.equal(pathFromLink([{ survey_id: "not-a-uuid", code: CODE }]), null);
  assert.equal(pathFromLink([{ survey_id: SURVEY, code: "short" }]), null);
});

test("buildAnswers covers exactly the items, or gives null", () => {
  const items = [{ id: "a" }, { id: "b" }];
  assert.deepEqual(buildAnswers(items, { a: 1, b: 6, extra: 3 }), { a: 1, b: 6 });
  assert.equal(buildAnswers(items, { a: 1 }), null);
  assert.equal(buildAnswers(items, { a: 1, b: 7 }), null);
  assert.equal(buildAnswers(items, { a: 1, b: 2.5 }), null);
  assert.equal(buildAnswers([], {}), null);
});

test("submit refusals map to what the reader is told", () => {
  assert.equal(submitOutcome({ code: "23505" }), "used");
  assert.equal(submitOutcome({ code: "P0001" }), "closed");
  assert.equal(submitOutcome({ code: "22023" }), "invalid");
  assert.equal(submitOutcome({ code: "PGRST202" }), "other");
  assert.equal(submitOutcome(null), "other");
  assert.equal(submitErrorMessage({ code: "23505" }), CODE_USED_MESSAGE);
  assert.equal(submitErrorMessage({ code: "P0001" }), SURVEY_CLOSED_MESSAGE);
  // An unexpected error is not echoed (it could carry anything the database said).
  assert.equal(submitErrorMessage({ code: "XX000", message: "internal detail" }).includes("internal detail"), false);
});
