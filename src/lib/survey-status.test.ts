// Run with `npm test`. Mirrors 023's survey_is_open(): closed = status 'closed' or closes_at <= now.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isSurveyClosed } from "./survey-status.ts";

const now = new Date("2026-12-13T12:00:00Z");

test("a draft or active survey with no close date is open", () => {
  assert.equal(isSurveyClosed({ status: "draft", closes_at: null }, now), false);
  assert.equal(isSurveyClosed({ status: "active", closes_at: null }, now), false);
  assert.equal(isSurveyClosed({ status: null, closes_at: null }, now), false);
});

test("status 'closed' closes it, whatever the date", () => {
  assert.equal(isSurveyClosed({ status: "closed", closes_at: null }, now), true);
  assert.equal(isSurveyClosed({ status: "closed", closes_at: "2027-01-01T00:00:00Z" }, now), true);
});

test("a close date at or before now closes it; a later one does not", () => {
  assert.equal(isSurveyClosed({ status: "active", closes_at: "2026-12-13T11:59:59Z" }, now), true);
  assert.equal(isSurveyClosed({ status: "active", closes_at: "2026-12-13T12:00:00Z" }, now), true);
  assert.equal(isSurveyClosed({ status: "active", closes_at: "2026-12-13T12:00:01Z" }, now), false);
  // PostgREST's timestamptz format, with an offset.
  assert.equal(isSurveyClosed({ status: "draft", closes_at: "2026-07-20T16:40:34.269688+00:00" }, now), true);
});
