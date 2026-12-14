// Run with `npm test` (Node's built-in test runner; no packages needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import { rosterErrorMessage, signInMessage, validateRosterEntry } from "./roster.ts";

test("a roster entry is trimmed, the email lower-cased, the role defaulting to teacher", () => {
  assert.deepEqual(
    validateRosterEntry({ email: "  Rae.Tester@School.ORG ", first_name: " Rae ", last_name: " Tester ", department: " Science " }),
    {
      ok: true,
      value: { email: "rae.tester@school.org", first_name: "Rae", last_name: "Tester", department: "Science", role: "teacher" },
    }
  );
});

test("department is optional and an admin can be added", () => {
  const r = validateRosterEntry({ email: "a@b.co", first_name: "A", last_name: "B", department: "  ", role: "Admin" });
  assert.deepEqual(r, { ok: true, value: { email: "a@b.co", first_name: "A", last_name: "B", department: null, role: "admin" } });
});

test("an empty or malformed email is refused", () => {
  assert.deepEqual(validateRosterEntry({ email: "  ", first_name: "A", last_name: "B" }), {
    ok: false,
    error: "Enter an email address.",
  });
  for (const email of ["not-an-email", "a@b", "a b@c.co", "a@@b.co"]) {
    const r = validateRosterEntry({ email, first_name: "A", last_name: "B" });
    assert.equal(r.ok, false, email);
  }
});

test("both names are required", () => {
  for (const [first_name, last_name] of [["", "B"], ["A", " "], [undefined, "B"], ["A", null]]) {
    assert.deepEqual(validateRosterEntry({ email: "a@b.co", first_name, last_name }), {
      ok: false,
      error: "Enter a first and a last name.",
    });
  }
});

test("only teacher or admin", () => {
  assert.deepEqual(validateRosterEntry({ email: "a@b.co", first_name: "A", last_name: "B", role: "superadmin" }), {
    ok: false,
    error: "The role must be teacher or admin.",
  });
});

test("the sign-in message names the site's login page and the email", () => {
  assert.equal(
    signInMessage("https://mentorful.etotheric.com", "rae@school.org"),
    "Tell them to sign in at https://mentorful.etotheric.com/login with rae@school.org."
  );
  assert.equal(signInMessage("http://localhost:3003/", "a@b.co"), "Tell them to sign in at http://localhost:3003/login with a@b.co.");
});

test("the database's own refusals are shown as written", () => {
  for (const code of ["22023", "23505", "42501", "P0002"]) {
    assert.equal(rosterErrorMessage({ code, message: "Readable." }), "Readable.");
  }
});

test("making someone in a pending request a lead: the database's message reaches the lead word for word (045, C12)", () => {
  const message = "Logan Wilson has a pending pairing request. Approve or reject it first.";
  assert.equal(rosterErrorMessage({ code: "22023", message }), message);
});

test("a missing grant or an unknown error is not passed off as a refusal", () => {
  assert.match(
    rosterErrorMessage({ code: "42501", message: "permission denied for function add_to_roster" }),
    /^Something went wrong/
  );
  assert.match(rosterErrorMessage({ code: "XX000", message: "boom" }), /^Something went wrong: boom$/);
  assert.match(rosterErrorMessage({ code: "PGRST202", message: "not found" }), /isn't available yet/);
});
