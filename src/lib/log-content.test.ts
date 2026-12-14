// Run with `npm test` (Node's built-in test runner; no packages needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import { CONTENT_REQUIRED, DOMAIN_REQUIRED, domainFromForm, draftRole, logContentFromForm } from "./log-content.ts";
import { TAG_REQUIRED } from "./strategic-tag.ts";

function form(fields: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
}

test("the form's domain is used when it is one of the five", () => {
  assert.deepEqual(domainFromForm("PLANNING", "CLASSROOM"), { ok: true, domain: "PLANNING" });
  assert.deepEqual(domainFromForm(" CELEBRATIONS ", null), { ok: true, domain: "CELEBRATIONS" });
});

test("an empty domain falls back to the pairing's", () => {
  assert.deepEqual(domainFromForm("", "COMMUNICATION"), { ok: true, domain: "COMMUNICATION" });
  assert.deepEqual(domainFromForm(null, "ASSESSMENT"), { ok: true, domain: "ASSESSMENT" });
});

test("no domain at all is refused, never stored empty", () => {
  assert.deepEqual(domainFromForm("", null), { ok: false, error: DOMAIN_REQUIRED });
  assert.deepEqual(domainFromForm(undefined, ""), { ok: false, error: DOMAIN_REQUIRED });
});

test("a domain that isn't one of the five is refused, not replaced by the pairing's", () => {
  assert.deepEqual(domainFromForm("structural", "CLASSROOM"), { ok: false, error: DOMAIN_REQUIRED });
  assert.deepEqual(domainFromForm("classroom", "CLASSROOM"), { ok: false, error: DOMAIN_REQUIRED });
  assert.deepEqual(domainFromForm("", "NOT_A_DOMAIN"), { ok: false, error: DOMAIN_REQUIRED });
});

test("a valid form gives exactly the columns to write, trimmed, empties as null", () => {
  const got = logContentFromForm(
    form({ domain: "", strategic_tag: " AI Adoption ", vision: " Goal ", strength_noted: "", resources: "A book" }),
    "PLANNING"
  );
  assert.deepEqual(got, {
    ok: true,
    values: {
      domain: "PLANNING",
      strategic_tag: "AI Adoption",
      vision: "Goal",
      strength_noted: null,
      more_frequently: null,
      less_frequently: null,
      resources: "A book",
    },
  });
});

test("content, domain and tag are each required, in that order", () => {
  assert.deepEqual(logContentFromForm(form({ domain: "CLASSROOM", strategic_tag: "x", vision: "  " }), null), {
    ok: false,
    error: CONTENT_REQUIRED,
  });
  assert.deepEqual(logContentFromForm(form({ strategic_tag: "x", strength_noted: "s" }), null), {
    ok: false,
    error: DOMAIN_REQUIRED,
  });
  assert.deepEqual(logContentFromForm(form({ domain: "CLASSROOM", strategic_tag: " ", vision: "v" }), null), {
    ok: false,
    error: TAG_REQUIRED,
  });
});

test("only the author's draft is editable; the partner only reads it", () => {
  assert.equal(draftRole({ status: "draft", logged_by: "me" }, "me"), "editable");
  assert.equal(draftRole({ status: "draft", logged_by: "partner" }, "me"), "partner-draft");
  assert.equal(draftRole({ status: "draft", logged_by: null }, "me"), "partner-draft");
});

test("a submitted log is read-only for both people", () => {
  assert.equal(draftRole({ status: "submitted", logged_by: "me" }, "me"), "submitted");
  assert.equal(draftRole({ status: "submitted", logged_by: "partner" }, "me"), "submitted");
});
