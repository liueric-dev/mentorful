// Run with `npm test` (Node's built-in test runner; no packages needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEMO_ACCOUNTS,
  demoBannerText,
  demoRoleFromClaims,
  isDemoRole,
  otherDemoRole,
} from "./demo.ts";

test("reads the demo role from app_metadata", () => {
  assert.equal(demoRoleFromClaims({ app_metadata: { demo_role: "lead" } }), "lead");
  assert.equal(demoRoleFromClaims({ app_metadata: { demo_role: "teacher" } }), "teacher");
});

test("an ordinary account is not a demo account", () => {
  assert.equal(demoRoleFromClaims({ app_metadata: { provider: "email" } }), null);
  assert.equal(demoRoleFromClaims({ email: "lead@demo.etotheric.com" }), null);
  assert.equal(demoRoleFromClaims(null), null);
  assert.equal(demoRoleFromClaims(undefined), null);
});

test("user_metadata, which a user can edit, does not count", () => {
  assert.equal(demoRoleFromClaims({ user_metadata: { demo_role: "lead" } }), null);
});

test("an unknown or malformed role is not a demo role", () => {
  for (const bad of ["admin", "Lead", "", 1, true, {}, ["lead"]]) {
    assert.equal(demoRoleFromClaims({ app_metadata: { demo_role: bad } }), null);
    assert.equal(isDemoRole(bad), false);
  }
  assert.equal(demoRoleFromClaims({ app_metadata: "lead" }), null);
});

test("the two accounts are distinct and land where each role works", () => {
  const { lead, teacher } = DEMO_ACCOUNTS;
  assert.notEqual(lead.email, teacher.email);
  assert.notEqual(lead.profileId, teacher.profileId);
  assert.equal(lead.landing, "/admin");
  assert.equal(teacher.landing, "/dashboard");
  for (const a of [lead, teacher]) {
    assert.ok(!a.email.endsWith("mentorful.co"), "demo mail must not go to the client's domain");
  }
});

test("switching goes to the other role", () => {
  assert.equal(otherDemoRole("lead"), "teacher");
  assert.equal(otherDemoRole("teacher"), "lead");
});

test("the banner names the person and the role", () => {
  assert.equal(demoBannerText("lead"), "Demo school, signed in as Imani Ellis, school lead");
  assert.equal(demoBannerText("teacher"), "Demo school, signed in as Priya Shah, teacher");
});
