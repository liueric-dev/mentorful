// Run with `npm test` (Node's built-in test runner; no packages needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import { safeNext, safeNextPath } from "./safe-next.ts";

const ORIGIN = "https://mentorful.etotheric.com";

test("keeps a path on this site, with its query and hash", () => {
  assert.equal(safeNext("/report", ORIGIN), "/report");
  assert.equal(safeNext("/admin/map?cycle=1#top", ORIGIN), "/admin/map?cycle=1#top");
});

test("falls back when there is no next", () => {
  assert.equal(safeNext(null, ORIGIN), "/dashboard");
  assert.equal(safeNext(undefined, ORIGIN), "/dashboard");
  assert.equal(safeNext("", ORIGIN), "/dashboard");
});

test("refuses anything that leaves the site (A6)", () => {
  for (const hostile of [
    "@evil.example", // origin + this = a user name on evil.example
    "//evil.example", // protocol-relative: another host
    "/\\evil.example", // browsers read the backslash as a slash
    "/\\/evil.example",
    "https://evil.example/dashboard",
    "javascript:alert(1)",
    "evil.example",
    " /dashboard", // must start with "/" exactly
  ]) {
    assert.equal(safeNext(hostile, ORIGIN), "/dashboard", `should refuse ${JSON.stringify(hostile)}`);
  }
});

test("uses the given fallback", () => {
  assert.equal(safeNext("//evil.example", ORIGIN, "/login"), "/login");
});

test("safeNextPath: a form field's next is kept when it stays on the site (O8)", () => {
  assert.equal(safeNextPath("/admin/map", "/admin"), "/admin/map");
  assert.equal(safeNextPath("/dashboard?notice=x", "/admin"), "/dashboard?notice=x");
});

test("safeNextPath: anything else falls back to the account's landing page", () => {
  for (const bad of [
    "https://evil.example",
    "//evil.example",
    "@evil.example",
    "/\\evil.example",
    "",
    null,
    undefined,
    new Blob(["/admin/map"]), // a file upload in place of the field
  ]) {
    assert.equal(safeNextPath(bad, "/admin"), "/admin", `should refuse ${String(bad)}`);
  }
});
