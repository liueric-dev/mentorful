// Run with `npm test`. The leadership page's pure pieces kept from task 47's tiles (task 50 replaced the tiles with
// tabs, tested in lead-tabs.test.ts): department mixing, the pace line's weeks and flat stretches, each cycle's
// figures, the strengths, the Culture Scan's counts and the latest wave's headline (today 2025-12-22).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NOT_SET_UP,
  cultureView,
  departmentMixing,
  evenPace,
  flatSentence,
  flatStretches,
  mondayOf,
  numberWord,
  paceWeeks,
  parsePace,
  parseScanCounts,
  partOfMonth,
  scanWindowView,
  strengthsView,
  tile5,
  type Released,
} from "./lead-tiles.ts";
import { computeReportStats } from "./report/stats.ts";
import { fallbackItems, generateWave, WAVES } from "../../scripts/seed-synthetic-culture-scan.ts";

const NOW = new Date("2026-12-14T15:00:00Z");

// visit_pace(Fall 2025) after 050, as 050 pins it.
const DEMO_PACE = {
  pairs: 34,
  visits: 33,
  steps: [
    { week: "2025-09-15", visits: 5 },
    { week: "2025-10-06", visits: 10 },
    { week: "2025-10-20", visits: 15 },
    { week: "2025-11-10", visits: 20 },
    { week: "2025-11-24", visits: 25 },
    { week: "2025-12-08", visits: 30 },
  ],
};

// ------------------------------------------------------------------------------------------------ helpers

test("numberWord, mondayOf and partOfMonth", () => {
  assert.equal(numberWord(3), "three");
  assert.equal(numberWord(10), "ten");
  assert.equal(numberWord(21), "21");
  assert.equal(mondayOf("2025-09-01"), "2025-09-01"); // a Monday
  assert.equal(mondayOf("2025-12-20"), "2025-12-15"); // a Saturday
  assert.equal(mondayOf("2025-12-21"), "2025-12-15"); // a Sunday
  assert.equal(partOfMonth("2025-09-15"), "mid-September");
  assert.equal(partOfMonth("2025-10-20"), "late October");
  assert.equal(partOfMonth("2025-03-03"), "early March");
  assert.equal(partOfMonth("2025-03-10"), "early March");
  assert.equal(partOfMonth("2025-03-19"), "mid-March");
});

test("parsePace", () => {
  assert.deepEqual(parsePace(DEMO_PACE), DEMO_PACE);
  assert.equal(parsePace({ pairs: 3, visits: 1 }), null);
  assert.equal(parsePace({ pairs: 3, visits: 1, steps: [{ week: "Sep 1", visits: 5 }] }), null);
  assert.equal(parsePace(null), null);
});

// ------------------------------------------------------------------------------------------------ tile 1

const T = (id: string, department: string | null) => ({ id, first_name: id, last_name: "X", department });

test("department mixing: edges, pairs inside, never-paired department pairs, per-cycle bars and the unpaired", () => {
  const teachers = [T("a1", "Art"), T("a2", "Art"), T("m1", "Math"), T("m2", "Math"), T("s1", "Science"), T("u1", null)];
  const pairings = [
    { id: "p1", cycle_id: "c1", host_id: "a1", visitor_id: "m1" },
    { id: "p2", cycle_id: "c2", host_id: "m1", visitor_id: "a2" },
    { id: "p3", cycle_id: "c2", host_id: "m1", visitor_id: "m2" },
    // A person not on the teacher list (since made a lead) counts in the totals only.
    { id: "p4", cycle_id: "c2", host_id: "lead", visitor_id: "s1" },
  ];
  const mix = departmentMixing(teachers, pairings, [
    { id: "c1", name: "One" },
    { id: "c2", name: "Two" },
    { id: "c3", name: "Three (no pairs)" },
  ]);
  assert.deepEqual(mix.departments, [
    { name: "Art", teachers: 2 },
    { name: "Math", teachers: 2 },
    { name: "Science", teachers: 1 },
  ]);
  assert.deepEqual(mix.edges, [{ a: "Art", b: "Math", pairs: 2 }]);
  assert.deepEqual(mix.inside, { Art: 0, Math: 1, Science: 0 });
  assert.deepEqual(mix.never, [
    ["Art", "Science"],
    ["Math", "Science"],
  ]);
  assert.deepEqual(mix.perCycle, [
    { cycleId: "c1", name: "One", across: 1, total: 1 },
    { cycleId: "c2", name: "Two", across: 1, total: 3 },
  ]);
  assert.deepEqual(
    mix.unpaired.map((t) => t.id),
    ["u1"],
  );
  assert.equal(mix.unassigned, 1);
  assert.equal(mix.ready, true);
});

test("mixing waits for departments: under 2 departments, or more than half the teachers without one", () => {
  const one = departmentMixing([T("a", "Art"), T("b", "Art")], [], []);
  assert.equal(one.ready, false);
  const half = departmentMixing([T("a", "Art"), T("b", "Math"), T("c", null), T("d", null)], [], []);
  assert.equal(half.ready, true);
  const most = departmentMixing([T("a", "Art"), T("b", "Math"), T("c", null), T("d", null), T("e", null)], [], []);
  assert.equal(most.ready, false);
});

// ------------------------------------------------------------------------------------------------ tile 2

test("the pace line: a point per week, levels from the steps, and both flat stretches named", () => {
  const weeks = paceWeeks(DEMO_PACE.steps, "2025-09-01", "2025-12-20");
  assert.equal(weeks.length, 16);
  assert.equal(weeks[0].week, "2025-09-01");
  assert.equal(weeks[15].week, "2025-12-15");
  assert.deepEqual(
    weeks.map((w) => w.level),
    [0, 0, 5, 5, 5, 10, 10, 15, 15, 15, 20, 20, 25, 25, 30, 30],
  );
  const flats = flatStretches(weeks);
  assert.deepEqual(flats, [
    { from: "2025-09-15", weeks: 3 },
    { from: "2025-10-20", weeks: 3 },
  ]);
  assert.equal(
    flatSentence(flats),
    "The line was flat for three weeks from mid-September and for three weeks from late October.",
  );
  assert.equal(flatSentence([]), null);
  assert.equal(
    flatSentence([{ from: "2025-01-06", weeks: 3 }, { from: "2025-02-03", weeks: 4 }, { from: "2025-03-24", weeks: 5 }]),
    "The line was flat for three weeks from early January, for four weeks from early February and for five weeks from late March.",
  );
});

test("the pace line reaches a step submitted after the cycle ended", () => {
  const weeks = paceWeeks([{ week: "2026-01-05", visits: 5 }], "2025-09-01", "2025-12-20");
  assert.equal(weeks[weeks.length - 1].week, "2026-01-05");
  assert.equal(weeks[weeks.length - 1].level, 5);
  assert.equal(weeks.length, 19);
});

test("the even pace: pairs × days gone ÷ the cycle's days, rounded, clamped to the cycle", () => {
  assert.equal(evenPace(34, "2025-09-01", "2025-12-20", "2025-08-01"), 0);
  assert.equal(evenPace(34, "2025-09-01", "2025-12-20", "2025-09-01"), 0);
  // 55 of 110 days.
  assert.equal(evenPace(34, "2025-09-01", "2025-12-20", "2025-10-26"), 17);
  assert.equal(evenPace(34, "2025-09-01", "2025-12-20", "2026-01-10"), 34);
  assert.equal(evenPace(34, null, "2025-12-20", "2025-10-26"), null);
});

// ------------------------------------------------------------------------------------------------ tile 3

test("the strengths: the shown ones, then the other n", () => {
  const strengths = [
    { tag: "Classroom Presence", count: 6 },
    { tag: "Unit Architecture", count: 6 },
    { tag: "Discussion Craft", count: 5 },
    { tag: "Family Communication", count: 5 },
    { tag: "Student Conferencing", count: 5 },
    { tag: "Task Design", count: 5 },
    ...Array.from({ length: 10 }, (_, i) => ({ tag: `t${i}`, count: null })),
  ];
  const v = strengthsView({ submitted: 33, strengths, domains: [] });
  assert.equal(v.kind, "strengths");
  if (v.kind !== "strengths") return;
  assert.equal(v.shown.length, 6);
  assert.equal(v.otherLine, "The other ten strengths: fewer than 5 records each.");
  assert.deepEqual(strengthsView({ submitted: null }), { kind: "few" });
  assert.deepEqual(strengthsView({ unavailable: "not-set-up" }), { kind: "none", text: NOT_SET_UP });
});

// ------------------------------------------------------------------------------------------------ tile 4

const WAVE3 = { id: "w3", wave: 3, closes_at: null };
const WAVE2 = { id: "w2", wave: 2, closes_at: "2026-11-20T17:00:00Z" };

test("the scan window: the open wave with its links not sent and the last wave's count; else the last closed", () => {
  const counts = { status: "open" as const, n: 0, headcount: 59, floor: 36 };
  const last = { status: "released" as const, n: 46, headcount: 53, floor: 32 };
  const open = scanWindowView({
    open: { survey: WAVE3, counts },
    withEmail: 59,
    sent: 0,
    lastClosed: { survey: WAVE2, counts: last },
    anySurvey: true,
    demo: true,
    now: NOW,
  });
  assert.equal(open.kind, "open");
  if (open.kind !== "open") return;
  assert.equal(open.notSent, 59);
  assert.equal(open.closesInDays, null);
  assert.deepEqual(open.last, { wave: 2, n: 46, headcount: 53 });
  const unknown = scanWindowView({ open: { survey: WAVE3, counts }, withEmail: 59, sent: null, lastClosed: null, anySurvey: true, demo: false, now: NOW });
  assert.equal(unknown.kind === "open" && unknown.notSent, null);
  const closed = scanWindowView({ open: null, withEmail: 59, sent: null, lastClosed: { survey: WAVE2, counts: last }, anySurvey: true, demo: false, now: NOW });
  assert.equal(closed.kind, "closed");
  assert.equal(scanWindowView({ open: null, withEmail: 0, sent: null, lastClosed: null, anySurvey: false, demo: false, now: NOW }).kind, "none");
});

test("parseScanCounts", () => {
  assert.deepEqual(parseScanCounts({ status: "open", n: 0, headcount: 59, floor: 36, dimensions: null }), {
    status: "open",
    n: 0,
    headcount: 59,
    floor: 36,
  });
  assert.equal(parseScanCounts({ n: 0, headcount: 59, floor: 36 }), null);
});

// ------------------------------------------------------------------------------------------------ tile 5

function demoWaves(): [Released, Released] {
  const items = fallbackItems();
  const s1 = computeReportStats(generateWave(items, WAVES[1]).rows, items);
  const s2 = computeReportStats(generateWave(items, WAVES[2]).rows, items);
  return [
    { survey: { id: "w1", name: "School Culture Scan", wave: 1 }, closesAt: "2026-07-20T16:40:00Z", stats: s1 },
    { survey: { id: "w2", name: "School Culture Scan", wave: 2 }, closesAt: "2026-11-20T17:00:00Z", stats: s2 },
  ];
}

test("tile 5, the demo: Structural up, 3.10 → 3.61 · the rest within noise; Now within 42 days of wave 2's close", () => {
  const [w1, w2] = demoWaves();
  const view = cultureView({ latest: w2, previous: w1, earlierNotReleased: null, floor: 36 });
  assert.equal(view.kind, "compare");
  assert.deepEqual(tile5(view, NOW), {
    now: true,
    headline: "Structural up",
    line: "3.10 → 3.61 · the rest within noise",
  });
  // 43 days after the close: no longer Now.
  assert.equal(tile5(view, new Date("2027-01-02T18:00:00Z")).now, false);
});

test("tile 5: one wave, an earlier one not released, none, and no clear change", () => {
  const [w1, w2] = demoWaves();
  const one = tile5(cultureView({ latest: w1, previous: null, earlierNotReleased: null, floor: null }), NOW);
  assert.equal(one.headline, "Efficacy 4.54");
  assert.equal(one.line, "wave 1 · nothing to compare yet");
  const gap = tile5(cultureView({ latest: w2, previous: null, earlierNotReleased: 1, floor: null }), NOW);
  assert.equal(gap.line, "wave 2 · wave 1 had too few answers to compare");
  const none = tile5(cultureView({ latest: null, previous: null, earlierNotReleased: null, floor: 36 }), NOW);
  assert.deepEqual([none.headline, none.line], ["No result yet", "a result needs a closed scan with 36 answers"]);
  const same = tile5(cultureView({ latest: { ...w1, survey: { ...w1.survey, wave: 2 } }, previous: w1, earlierNotReleased: null, floor: null }), NOW);
  assert.equal(same.headline, "No clear change");
  assert.equal(same.line, "all four within noise, wave 1 → 2");
});

test("tile 5 with two dimensions changed: the larger |difference| ÷ SE first, +1 more", () => {
  const [w1, w2] = demoWaves();
  const shifted = structuredClone(w2);
  shifted.stats.dimensions.cognitive.mean = w1.stats.dimensions.cognitive.mean - 0.6;
  const t = tile5(cultureView({ latest: shifted, previous: w1, earlierNotReleased: null, floor: null }), NOW);
  assert.match(t.headline, /^(Structural up|Cognitive down) \+1 more$/);
  assert.ok(!t.line?.includes("the rest within noise"));
});

// ------------------------------------------------------------------------------------------------ the page


