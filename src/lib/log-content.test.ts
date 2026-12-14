// Run with `npm test` (Node's built-in test runner; no packages needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CONTENT_REQUIRED,
  DOMAIN_REQUIRED,
  MAX_STRENGTH_TAGS,
  MAX_STRENGTH_TAG_LENGTH,
  TAGS_UNREADABLE,
  TOO_MANY_TAGS,
  domainFromForm,
  draftRole,
  logContentFromForm,
  parseStrengthTags,
  tagTooLong,
  tagsOf,
} from "./log-content.ts";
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
      strength_tags: null,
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

test("strength tags: nothing chosen is null, never an empty list", () => {
  for (const v of [null, undefined, "", "  ", "[]", '["", "  "]']) {
    assert.deepEqual(parseStrengthTags(v), { ok: true, tags: null }, String(v));
  }
});

test("strength tags are trimmed, and duplicates dropped ignoring case (first spelling kept)", () => {
  assert.deepEqual(parseStrengthTags('[" Rubric Clarity ", "rubric clarity", "Exit tickets", "EXIT TICKETS"]'), {
    ok: true,
    tags: ["Rubric Clarity", "Exit tickets"],
  });
});

test("strength tags that aren't a JSON list of strings are refused", () => {
  for (const v of ["Rubric Clarity", "{", '{"a": 1}', '"Rubric Clarity"', '["ok", 3]', "[null]"]) {
    assert.deepEqual(parseStrengthTags(v), { ok: false, error: TAGS_UNREADABLE }, v);
  }
});

test("strength tag limits match the database's CHECK (12 tags, 40 characters)", () => {
  assert.equal(MAX_STRENGTH_TAGS, 12);
  assert.equal(MAX_STRENGTH_TAG_LENGTH, 40);
  const twelve = Array.from({ length: 12 }, (_, i) => `tag ${i}`);
  assert.deepEqual(parseStrengthTags(JSON.stringify(twelve)), { ok: true, tags: twelve });
  assert.deepEqual(parseStrengthTags(JSON.stringify([...twelve, "one more"])), { ok: false, error: TOO_MANY_TAGS });
  // Duplicates are dropped before counting.
  assert.equal(parseStrengthTags(JSON.stringify([...twelve, "TAG 0"])).ok, true);

  const forty = "a".repeat(40);
  assert.deepEqual(parseStrengthTags(JSON.stringify([forty])), { ok: true, tags: [forty] });
  const fortyOne = "a".repeat(41);
  assert.deepEqual(parseStrengthTags(JSON.stringify([fortyOne])), { ok: false, error: tagTooLong(fortyOne) });
});

test("tag length counts characters, as Postgres does, not UTF-16 units", () => {
  const emoji = "\u{1F331}".repeat(40); // 40 characters, 80 UTF-16 units
  assert.deepEqual(parseStrengthTags(JSON.stringify([emoji])), { ok: true, tags: [emoji] });
});

test("a log form carries its strength tags, or refuses bad ones", () => {
  const ok = logContentFromForm(
    form({ domain: "ASSESSMENT", strategic_tag: "t", vision: "v", strength_tags: '["Mastery Checks", "Mine"]' }),
    null
  );
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.ok && ok.values.strength_tags, ["Mastery Checks", "Mine"]);
  assert.deepEqual(
    logContentFromForm(form({ domain: "ASSESSMENT", strategic_tag: "t", vision: "v", strength_tags: "nope" }), null),
    { ok: false, error: TAGS_UNREADABLE }
  );
});

test("a stored strength_tags value shows as its strings only", () => {
  assert.deepEqual(tagsOf(["Rubric Clarity", "Mine"]), ["Rubric Clarity", "Mine"]);
  assert.deepEqual(tagsOf(["ok", 3, null, " "]), ["ok"]);
  assert.deepEqual(tagsOf(null), []);
  assert.deepEqual(tagsOf({ a: 1 }), []);
});
