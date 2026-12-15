// Run with `npm test` (Node's built-in test runner; no packages needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TAG_TO_DOMAIN, presetTagsForDomain } from "./domains.ts";
import { parseSchoolThemes, splitStrengths, themesView, type SchoolThemes } from "./school-themes.ts";

const SCRIPT = readFileSync(new URL("../../scripts/042_school_themes.sql", import.meta.url), "utf8");

/** The single-quoted SQL strings in a piece of the script ('' is a quote inside one). */
function sqlStrings(text: string): string[] {
  return [...text.matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1].replaceAll("''", "'"));
}

test("042's preset list in school_themes() is TAG_TO_DOMAIN's keys, in order", () => {
  const m = /presets constant text\[\] := array\[([\s\S]*?)\];/.exec(SCRIPT);
  assert.ok(m, "042 has no `presets constant text[] := array[...]`");
  assert.deepEqual(sqlStrings(m[1]), Object.keys(TAG_TO_DOMAIN));
});

test("042's tagging list is TAG_TO_DOMAIN, each tag at its place in its domain's presets", () => {
  const m = /insert into _042_preset \(tag, domain, i\) values([\s\S]*?);/.exec(SCRIPT);
  assert.ok(m, "042 has no `insert into _042_preset (tag, domain, i) values ...`");
  const rows = [...m[1].matchAll(/\('((?:[^']|'')*)', '([A-Z]+)', (\d)\)/g)].map((r) => ({
    tag: r[1].replaceAll("''", "'"),
    domain: r[2],
    i: Number(r[3]),
  }));
  const want = Object.entries(TAG_TO_DOMAIN).map(([tag, domain]) => ({
    tag,
    domain,
    i: presetTagsForDomain(domain).indexOf(tag),
  }));
  assert.deepEqual(rows, want);
});

// school_themes() for the demo's Fall 2025 after 042, as the database returns it.
const FALL_2025 = {
  submitted: 33,
  strengths: [
    { tag: "Classroom Presence", count: 6 },
    { tag: "Unit Architecture", count: 6 },
    { tag: "Discussion Craft", count: 5 },
    { tag: "Family Communication", count: 5 },
    { tag: "Student Conferencing", count: 5 },
    { tag: "Task Design", count: 5 },
    { tag: "Clear Explanations", count: null },
    { tag: "Data-Informed Reteach", count: null },
    { tag: "De-escalation and Repair", count: null },
    { tag: "Differentiation Planning", count: null },
    { tag: "Feedback Efficiency", count: null },
    { tag: "Mastery Checks", count: null },
    { tag: "Pacing and Sequencing", count: null },
    { tag: "Rubric Clarity", count: null },
    { tag: "Team Coordination", count: null },
    { tag: "Warm-Strict Culture", count: null },
  ],
  domains: [
    { domain: "CLASSROOM", count: 9 },
    { domain: "PLANNING", count: 9 },
    { domain: "COMMUNICATION", count: 8 },
    { domain: "ASSESSMENT", count: 7 },
    { domain: "CELEBRATIONS", count: null },
  ],
};

test("the demo's current cycle: six strengths, the rest under 5, five domains", () => {
  const themes = parseSchoolThemes(FALL_2025);
  assert.ok(themes);
  const view = themesView(themes);
  assert.equal(view.kind, "themes");
  if (view.kind !== "themes") return;
  assert.equal(view.submitted, 33);
  assert.deepEqual(view.strengths, [
    { label: "Classroom Presence", count: 6 },
    { label: "Unit Architecture", count: 6 },
    { label: "Discussion Craft", count: 5 },
    { label: "Family Communication", count: 5 },
    { label: "Student Conferencing", count: 5 },
    { label: "Task Design", count: 5 },
  ]);
  assert.equal(view.otherLine, "Other preset strengths: fewer than 5 records each");
  assert.deepEqual(view.domains, [
    { label: "Classroom Culture", text: "9" },
    { label: "Lesson Planning", text: "9" },
    { label: "Communication", text: "8" },
    { label: "Assessment & Feedback", text: "7" },
    { label: "Celebrations", text: "fewer than 5" },
  ]);
});

test("under 5 submitted records: one line, nothing else", () => {
  const themes = parseSchoolThemes({ submitted: null, strengths: null, domains: null });
  assert.deepEqual(themes, { submitted: null });
  assert.deepEqual(themesView(themes as SchoolThemes), { kind: "few" });
});

test("when the limit cuts a strength with a count, the line doesn't claim it is under 5", () => {
  const themes = parseSchoolThemes(FALL_2025);
  assert.ok(themes);
  const view = themesView(themes, 4);
  assert.ok(view.kind === "themes");
  assert.equal(view.strengths.length, 4);
  assert.equal(view.otherLine, "Other preset strengths: no more than 5 records each");
});

test("no strength with a count: the line says so for all of them", () => {
  const themes = parseSchoolThemes({
    ...FALL_2025,
    strengths: FALL_2025.strengths.map((s) => ({ ...s, count: null })),
  });
  assert.ok(themes);
  const view = themesView(themes);
  assert.ok(view.kind === "themes");
  assert.deepEqual(view.strengths, []);
  assert.equal(view.otherLine, "Preset strengths: fewer than 5 records each");
});

test("anything that isn't the function's shape shows nothing", () => {
  const bad: unknown[] = [
    null,
    undefined,
    "themes",
    [],
    {},
    { submitted: 4, strengths: [], domains: [] }, // a total under 5 must come back null
    { submitted: null, strengths: [], domains: null },
    { ...FALL_2025, strengths: [...FALL_2025.strengths, { tag: "A tag of my own", count: 5 }] },
    { ...FALL_2025, strengths: [{ tag: "classroom presence", count: 6 }] },
    { ...FALL_2025, strengths: [{ tag: "Task Design", count: 3 }] },
    { ...FALL_2025, strengths: [{ tag: "Task Design", count: 0 }] },
    { ...FALL_2025, strengths: [{ tag: "Task Design", count: 5 }, { tag: "Task Design", count: 5 }] },
    { ...FALL_2025, domains: [{ domain: "structural", count: 9 }] },
    { ...FALL_2025, domains: [{ domain: "PLANNING", count: 2 }] },
    { ...FALL_2025, strengths: null },
  ];
  for (const b of bad) assert.equal(parseSchoolThemes(b), null, JSON.stringify(b));
});

test("splitStrengths: three at once, the rest behind more", () => {
  const six = ["a", "b", "c", "d", "e", "f"];
  assert.deepEqual(splitStrengths(six), { first: ["a", "b", "c"], more: ["d", "e", "f"] });
  assert.deepEqual(splitStrengths(["a", "b", "c"]), { first: ["a", "b", "c"], more: [] });
  assert.deepEqual(splitStrengths(["a"]), { first: ["a"], more: [] });
  assert.deepEqual(splitStrengths([]), { first: [], more: [] });
});
