// Run with `npm test` (Node's built-in test runner; no packages needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import { TAG_REQUIRED, defaultStrategicTag, journalTag, submitBlocker, tagFromForm } from "./strategic-tag.ts";

test("the default is the pairing's tag when it has one", () => {
  assert.equal(defaultStrategicTag("Feedback loops", "AI Adoption"), "Feedback loops");
});

test("otherwise the cycle's strategic priority", () => {
  assert.equal(defaultStrategicTag(null, "AI Adoption"), "AI Adoption");
  assert.equal(defaultStrategicTag(undefined, "AI Adoption"), "AI Adoption");
  assert.equal(defaultStrategicTag("   ", "AI Adoption"), "AI Adoption");
});

test("empty when neither has one; values are trimmed", () => {
  assert.equal(defaultStrategicTag(null, null), "");
  assert.equal(defaultStrategicTag("", "  "), "");
  assert.equal(defaultStrategicTag("  AI Adoption ", null), "AI Adoption");
});

test("a new log stores the form's tag, trimmed", () => {
  assert.deepEqual(tagFromForm("  Student voice "), { ok: true, tag: "Student voice" });
});

test("an empty tag is refused with a readable message", () => {
  for (const v of ["", "   ", null, undefined]) {
    assert.deepEqual(tagFromForm(v), { ok: false, error: TAG_REQUIRED });
  }
});

test("a draft with a domain and a tag can be submitted", () => {
  assert.equal(submitBlocker({ domain: "CLASSROOM", strategic_tag: "AI Adoption" }), null);
});

test("a draft with no tag or no domain can't be submitted", () => {
  assert.match(submitBlocker({ domain: "CLASSROOM", strategic_tag: null }) ?? "", /has no strategic tag,/);
  assert.match(submitBlocker({ domain: "CLASSROOM", strategic_tag: "  " }) ?? "", /has no strategic tag,/);
  assert.match(submitBlocker({ domain: null, strategic_tag: "AI Adoption" }) ?? "", /has no domain,.*Edit the draft and add it,/);
  assert.match(submitBlocker({ domain: null, strategic_tag: null }) ?? "", /has no domain or strategic tag,.*Edit the draft and add them,/);
});

test("the blocker says to edit the draft, not to log it again", () => {
  const msg = submitBlocker({ domain: "CLASSROOM", strategic_tag: "" }) ?? "";
  assert.match(msg, /Edit the draft/);
  assert.doesNotMatch(msg, /log the conversation again|new entry/);
});

test("the journal shows the tag trimmed, and nothing when there is none (V15)", () => {
  assert.equal(journalTag(" AI Adoption "), "AI Adoption");
  assert.equal(journalTag(null), null);
  assert.equal(journalTag(undefined), null);
  assert.equal(journalTag("   "), null);
  assert.equal(journalTag(42), null);
});
