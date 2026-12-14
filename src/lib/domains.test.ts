// Run with `npm test` (Node's built-in test runner; no packages needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import { STRENGTH_DOMAINS, presetTagsForDomain } from "./domains.ts";

test("a log's preset strength tags are its domain's four profile tags, in order", () => {
  assert.deepEqual(presetTagsForDomain("ASSESSMENT"), [
    "Rubric Clarity",
    "Feedback Efficiency",
    "Mastery Checks",
    "Data-Informed Reteach",
  ]);
  for (const d of STRENGTH_DOMAINS) assert.equal(presetTagsForDomain(d).length, 4, d);
});

test("Celebrations, no domain, or an unknown one has no preset: free text only", () => {
  assert.deepEqual(presetTagsForDomain("CELEBRATIONS"), []);
  assert.deepEqual(presetTagsForDomain(""), []);
  assert.deepEqual(presetTagsForDomain(null), []);
  assert.deepEqual(presetTagsForDomain("structural"), []);
});
