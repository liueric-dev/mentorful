/**
 * A fixed 100-teacher school for timing the faculty map (requirement D6, task 39).
 *
 * The spec's bar is "a school of 100 loads in under 3 seconds"; the demo school has
 * 51 teachers, so the map is timed on this sample instead, rendered by
 * /dev/map-benchmark (local only, MAP_BENCHMARK=1). Nothing here touches a database.
 *
 * The shape is exactly what /admin/map passes to FacultyMapClient: the type is read
 * off the component, and each field is built the way the page builds it (domains
 * from the strength tags, archetype and teaching style as labels, an edge's label
 * the pairing's strategic tag, else its domain). Deterministic: a seeded generator,
 * so every run times the same school.
 */
import type { ComponentProps } from "react";
import type FacultyMapClient from "../app/admin/map/FacultyMapClient.tsx";
import {
  ARCHETYPE_LABEL,
  DOMAIN_LABEL,
  STRENGTH_DOMAINS,
  TAG_TO_DOMAIN,
  TEACHING_STYLE,
  TEACHING_STYLES,
  domainsForTags,
} from "./domains.ts";

type MapProps = ComponentProps<typeof FacultyMapClient>;
export type MapFixture = { schoolName: string; cycleName: string } & MapProps;

export const FIXTURE_TEACHERS = 100;
export const FIXTURE_PAIRINGS = 50;
export const FIXTURE_DEPARTMENTS = [
  "Art",
  "English",
  "History",
  "Math",
  "Music",
  "Physical Education",
  "Science",
  "World Languages",
] as const;

const FIRST = [
  "Ava", "Ben", "Chloe", "Daniel", "Elena", "Felix", "Grace", "Hugo", "Iris", "Jonah",
  "Kara", "Leo", "Maya", "Noah", "Olive", "Priya", "Quinn", "Rosa", "Sam", "Tara",
];
const LAST = [
  "Adams", "Baker", "Chen", "Diaz", "Evans", "Foster", "Garcia", "Hughes", "Ito", "Jones",
  "Khan", "Lopez", "Morris", "Nguyen", "Owens", "Patel", "Reed", "Silva", "Turner", "Wong",
];
const STRATEGIC_TAGS = ["AI Adoption", "Literacy Across Subjects", "Student Voice"];

/** mulberry32: small, fast, and the same sequence for the same seed everywhere. */
function generator(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A uuid-shaped id that never collides with a real one (fixed prefix). */
function fixtureId(kind: number, n: number): string {
  return `f1a7f1a7-0000-4000-800${kind}-${String(n).padStart(12, "0")}`;
}

export function buildMapFixture(seed = 39): MapFixture {
  const rand = generator(seed);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)];
  const tags = Object.keys(TAG_TO_DOMAIN);
  const archetypes = Object.keys(ARCHETYPE_LABEL);

  const users: MapProps["users"] = [];
  for (let i = 0; i < FIXTURE_TEACHERS; i++) {
    const strengthTags: string[] = [];
    const want = 2 + Math.floor(rand() * 2);
    while (strengthTags.length < want) {
      const t = pick(tags);
      if (!strengthTags.includes(t)) strengthTags.push(t);
    }
    users.push({
      id: fixtureId(1, i + 1),
      name: `${FIRST[i % FIRST.length]} ${LAST[Math.floor(i / FIRST.length) * 4 + (i % 4)]}`,
      department: FIXTURE_DEPARTMENTS[i % FIXTURE_DEPARTMENTS.length],
      strengthTags,
      domains: domainsForTags(strengthTags).map((d) => DOMAIN_LABEL[d]),
      archetype: ARCHETYPE_LABEL[pick(archetypes)],
      teachingStyle: TEACHING_STYLE[pick(TEACHING_STYLES)].label,
    });
  }

  // Approved pairings: host -> visitor, no self-pairs, no pair twice either way.
  const edges: MapProps["edges"] = [];
  const seen = new Set<string>();
  while (edges.length < FIXTURE_PAIRINGS) {
    const host = pick(users).id;
    const visitor = pick(users).id;
    const key = [host, visitor].sort().join("|");
    if (host === visitor || seen.has(key)) continue;
    seen.add(key);
    const domain = pick(STRENGTH_DOMAINS);
    const strategicTag = rand() < 0.6 ? pick(STRATEGIC_TAGS) : null;
    edges.push({
      id: fixtureId(2, edges.length + 1),
      source: host,
      target: visitor,
      label: (strategicTag || domain || "").toString(),
    });
  }

  return { schoolName: "Benchmark School (sample)", cycleName: "Sample cycle", users, edges };
}

export const MAP_FIXTURE: MapFixture = buildMapFixture();
