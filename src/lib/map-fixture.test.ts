// Run with `npm test` (Node's built-in test runner; no packages needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FIXTURE_DEPARTMENTS,
  FIXTURE_PAIRINGS,
  FIXTURE_TEACHERS,
  MAP_FIXTURE,
  buildMapFixture,
} from "./map-fixture.ts";

test("100 teachers in 8 departments, 50 pairings", () => {
  assert.equal(MAP_FIXTURE.users.length, FIXTURE_TEACHERS);
  assert.equal(FIXTURE_TEACHERS, 100);
  assert.equal(MAP_FIXTURE.edges.length, FIXTURE_PAIRINGS);
  assert.equal(FIXTURE_PAIRINGS, 50);
  const departments = new Set(MAP_FIXTURE.users.map((u) => u.department));
  assert.deepEqual([...departments].sort(), [...FIXTURE_DEPARTMENTS].sort());
});

test("ids are unique, for teachers and pairings alike", () => {
  const ids = [...MAP_FIXTURE.users.map((u) => u.id), ...MAP_FIXTURE.edges.map((e) => e.id)];
  assert.equal(new Set(ids).size, ids.length);
});

test("every pairing's ends are teachers on the map, never the same one", () => {
  const nodes = new Set(MAP_FIXTURE.users.map((u) => u.id));
  for (const e of MAP_FIXTURE.edges) {
    assert.ok(nodes.has(e.source), `source ${e.source} is not a node`);
    assert.ok(nodes.has(e.target), `target ${e.target} is not a node`);
    assert.notEqual(e.source, e.target);
  }
});

test("no pair appears twice, in either direction", () => {
  const pairs = MAP_FIXTURE.edges.map((e) => [e.source, e.target].sort().join("|"));
  assert.equal(new Set(pairs).size, pairs.length);
});

test("each teacher carries what the map page builds: tags, domains, archetype, style", () => {
  for (const u of MAP_FIXTURE.users) {
    assert.ok(Array.isArray(u.strengthTags) && u.strengthTags.length >= 2);
    assert.ok((u.domains ?? []).length >= 1);
    assert.ok(u.archetype);
    assert.ok(u.teachingStyle);
    assert.ok(u.name.includes(" "));
  }
  assert.ok(MAP_FIXTURE.edges.every((e) => (e.label ?? "").length > 0));
});

test("deterministic: the same school every time", () => {
  assert.deepEqual(buildMapFixture(), MAP_FIXTURE);
  assert.notDeepEqual(buildMapFixture(40), MAP_FIXTURE);
});
