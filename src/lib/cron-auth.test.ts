// Run with `npm test` (Node's built-in test runner; no packages needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import { isAuthorizedCron } from "./cron-auth.ts";

const SECRET = "s3cret-value-long-enough-0123456789";

test("accepts Vercel's header when it carries the secret", () => {
  assert.equal(isAuthorizedCron(`Bearer ${SECRET}`, SECRET), true);
});

test("refuses a missing or wrong header", () => {
  assert.equal(isAuthorizedCron(null, SECRET), false);
  assert.equal(isAuthorizedCron("", SECRET), false);
  assert.equal(isAuthorizedCron(SECRET, SECRET), false);
  assert.equal(isAuthorizedCron(`Bearer ${SECRET}x`, SECRET), false);
  assert.equal(isAuthorizedCron("Bearer wrong", SECRET), false);
});

test("fails closed when the secret is unset or too short", () => {
  assert.equal(isAuthorizedCron("Bearer undefined", undefined), false);
  assert.equal(isAuthorizedCron("Bearer ", ""), false);
  assert.equal(isAuthorizedCron("Bearer short", "short"), false);
});
