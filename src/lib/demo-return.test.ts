// Run with `npm test` (Node's built-in test runner; no packages needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import { demoUnavailablePath } from "./demo-return.ts";

/** The page and the `next` a browser would read back from the path. */
function read(path: string) {
  const url = new URL(path, "https://site.invalid");
  return { page: url.pathname, demo: url.searchParams.get("demo"), next: url.searchParams.get("next") };
}

test("no next: back to the page with the notice only", () => {
  assert.equal(demoUnavailablePath("landing", null), "/?demo=unavailable");
  assert.equal(demoUnavailablePath("login", null), "/login?demo=unavailable");
  assert.equal(demoUnavailablePath("login", ""), "/login?demo=unavailable");
});

test("a safe next is kept, for each origin page", () => {
  assert.equal(demoUnavailablePath("login", "/admin/map"), "/login?demo=unavailable&next=%2Fadmin%2Fmap");
  assert.deepEqual(read(demoUnavailablePath("landing", "/report")), {
    page: "/",
    demo: "unavailable",
    next: "/report",
  });
});

test("a next with its own query and hash comes back unchanged", () => {
  const next = "/admin/map?cycle=abc&x=1#top";
  assert.deepEqual(read(demoUnavailablePath("login", next)), { page: "/login", demo: "unavailable", next });
});

test("an unsafe next is dropped (A6)", () => {
  for (const hostile of ["//evil.example", "https://evil.example/x", "@evil.example", "/\\evil.example", "javascript:alert(1)"]) {
    assert.equal(demoUnavailablePath("login", hostile), "/login?demo=unavailable", hostile);
    assert.equal(demoUnavailablePath("landing", hostile), "/?demo=unavailable", hostile);
  }
});

test("a next that isn't a string is dropped", () => {
  assert.equal(demoUnavailablePath("login", undefined), "/login?demo=unavailable");
  assert.equal(demoUnavailablePath("login", 42), "/login?demo=unavailable");
  assert.equal(demoUnavailablePath("login", new Blob(["/admin"])), "/login?demo=unavailable");
});

test("an unknown or missing origin page is the landing page", () => {
  assert.equal(demoUnavailablePath(null, null), "/?demo=unavailable");
  assert.equal(demoUnavailablePath("https://evil.example", "/admin/map"), "/?demo=unavailable&next=%2Fadmin%2Fmap");
  assert.equal(demoUnavailablePath("/login", null), "/?demo=unavailable");
});
