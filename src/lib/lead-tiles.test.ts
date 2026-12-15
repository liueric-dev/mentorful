// Run with `npm test`. The leadership page's five tiles (D9, D10, task 47): each tile's headline, line and tags in
// the states on the "every state" board, the demo's strings as the spec lists them (today 2025-12-22), the pace
// line's weeks and flat stretches, department mixing, and which tile the page opens on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cyclePhase, type PhaseCycle } from "./cycle-phase.ts";
import {
  NOT_SET_UP,
  cultureView,
  cycleFigures,
  departmentFocus,
  departmentMixing,
  evenPace,
  flatSentence,
  flatStretches,
  mondayOf,
  numberWord,
  paceView,
  paceWeeks,
  parseDept,
  parsePace,
  parseScanCounts,
  parseTile,
  partOfMonth,
  pickOpenTile,
  scanWindowView,
  strengthsView,
  tile1,
  tile2,
  tile3,
  tile4,
  tile5,
  type Mixing,
  type Released,
  type TileModel,
} from "./lead-tiles.ts";
import { computeReportStats } from "./report/stats.ts";
import { fallbackItems, generateWave, WAVES } from "../../scripts/seed-synthetic-culture-scan.ts";

const cyc = (id: string, name: string, starts_at: string | null, ends_at: string | null, status = "active") => ({
  id,
  name,
  status,
  starts_at,
  ends_at,
});

const FALL24 = { ...cyc("fall24", "Fall 2024", "2024-09-03", "2024-12-20", "complete"), strategic_priority: "Belonging" };
const SPRING25 = {
  ...cyc("spring25", "Spring 2025", "2025-01-21", "2025-05-30", "complete"),
  strategic_priority: "Assessment Literacy",
};
const FALL25 = { ...cyc("fall25", "Fall 2025", "2025-09-01", "2025-12-20", "active"), strategic_priority: "AI Adoption" };
const DEMO_CYCLES = [FALL24, SPRING25, FALL25];
const TODAY = "2025-12-22";
const NOW = new Date("2026-12-14T15:00:00Z");
const demoPhase = cyclePhase<PhaseCycle>(DEMO_CYCLES, TODAY);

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

test("parseTile and parsePace", () => {
  assert.equal(parseTile("3"), 3);
  assert.equal(parseTile("6"), null);
  assert.equal(parseTile(["1"]), null);
  assert.equal(parseTile(undefined), null);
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

  const art = departmentFocus(mix, "Art");
  assert.deepEqual(art, { name: "Art", teachers: 2, inside: 0, never: ["Science"], often: [{ name: "Math", pairs: 2 }] });
  assert.equal(departmentFocus(mix, "Drama"), null);
  assert.equal(parseDept("Math", mix), "Math");
  assert.equal(parseDept("Drama", mix), null);
  assert.equal(parseDept(undefined, mix), null);
});

test("mixing waits for departments: under 2 departments, or more than half the teachers without one", () => {
  const one = departmentMixing([T("a", "Art"), T("b", "Art")], [], []);
  assert.equal(one.ready, false);
  const half = departmentMixing([T("a", "Art"), T("b", "Math"), T("c", null), T("d", null)], [], []);
  assert.equal(half.ready, true);
  const most = departmentMixing([T("a", "Art"), T("b", "Math"), T("c", null), T("d", null), T("e", null)], [], []);
  assert.equal(most.ready, false);
  const tile = tile1({ mix: most, phase: demoPhase, cycleCount: 3, nextPairs: 0, pending: 0 });
  assert.equal(tile.headline, "—");
  assert.equal(tile.label, "3 of 5 teachers have no department");
  assert.equal(tile.line, "Mixing shows once departments are set");
});

/** The demo's mixing as the spec gives it: 12 department pairs never paired; 9 of 34 across in Fall 2025. */
function demoMix(): Mixing {
  return {
    departments: [],
    edges: [],
    inside: {},
    never: Array.from({ length: 12 }, (_, i) => [`A${i}`, `B${i}`] as [string, string]),
    perCycle: [
      { cycleId: "fall24", name: "Fall 2024", across: 17, total: 18 },
      { cycleId: "spring25", name: "Spring 2025", across: 26, total: 26 },
      { cycleId: "fall25", name: "Fall 2025", across: 9, total: 34 },
    ],
    unpaired: [],
    teachers: 57,
    unassigned: 0,
    ready: true,
  };
}

test("tile 1, the demo: 12 department pairs never paired; 9 of 34 crossed in Fall 2025; no tags", () => {
  const t = tile1({ mix: demoMix(), phase: demoPhase, cycleCount: 3, nextPairs: 0, pending: 0 });
  assert.deepEqual(t, {
    id: 1,
    now: false,
    needs: null,
    headline: "12",
    label: "department pairs never paired",
    line: "9 of 34 pairs crossed departments in Fall 2025",
  });
});

test("tile 1: no cycle yet, a next cycle planned, and pairing requests when no cycle runs", () => {
  const mix = { ...demoMix(), departments: [{ name: "A", teachers: 30 }, { name: "B", teachers: 27 }] };
  const none = tile1({ mix, phase: cyclePhase([], TODAY), cycleCount: 0, nextPairs: 0, pending: 0 });
  assert.equal(none.now, true);
  assert.equal(none.headline, "57 teachers");
  assert.equal(none.label, "in 2 departments · no one paired yet");

  const spring26 = cyc("spring26", "Spring 2026", "2026-03-02", "2026-06-12", "upcoming");
  const planning = cyclePhase<PhaseCycle>([...DEMO_CYCLES, spring26], "2026-02-20");
  const t = tile1({ mix, phase: planning, cycleCount: 4, nextPairs: 7, pending: 2 });
  assert.equal(t.now, true);
  assert.equal(t.needs, "2 pairing requests");
  assert.equal(t.headline, "7 pairs");
  assert.equal(t.label, "approved for Spring 2026, starting Mar 2, 2026");
  assert.equal(t.line, "12 department pairs never paired");

  // While a cycle runs, requests mark tile 2 instead.
  const running = cyclePhase<PhaseCycle>(DEMO_CYCLES, "2025-11-01");
  assert.equal(tile1({ mix, phase: running, cycleCount: 3, nextPairs: 0, pending: 1 }).needs, null);
  assert.equal(tile2(paceView({ phase: running, today: "2025-11-01", pace: DEMO_PACE, fallbackPairs: 0, fallbackVisits: null }), running, 1).needs, "1 pairing request");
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

test("tile 2, the demo: 33 of 34, Fall 2025 ended Dec 20; the whole line with both flat stretches", () => {
  const view = paceView({ phase: demoPhase, today: TODAY, pace: DEMO_PACE, fallbackPairs: 0, fallbackVisits: null });
  assert.equal(view.kind, "cycle");
  if (view.kind !== "cycle") return;
  assert.equal(view.ended, true);
  assert.equal(view.even, null);
  assert.ok(!("unavailable" in view.line));
  if ("unavailable" in view.line) return;
  assert.equal(view.line.weeks.length, 16);
  assert.equal(view.line.flats.length, 2);
  assert.deepEqual(tile2(view, demoPhase, 0), {
    id: 2,
    now: false,
    needs: null,
    label: null,
    headline: "33 of 34",
    line: "visits · Fall 2025 ended Dec 20",
  });
});

test("tile 2 while a cycle runs: behind an even pace, or on it, never ahead", () => {
  const phase = cyclePhase<PhaseCycle>(DEMO_CYCLES, "2025-10-26");
  const soFar = { pairs: 34, visits: 12, steps: DEMO_PACE.steps.filter((s) => s.week <= "2025-10-26") };
  const behind = paceView({ phase, today: "2025-10-26", pace: soFar, fallbackPairs: 0, fallbackVisits: null });
  const t = tile2(behind, phase, 0);
  assert.equal(t.now, true);
  assert.equal(t.headline, "12 of 34");
  assert.equal(t.line, "visits · 5 behind an even pace");
  if (behind.kind === "cycle" && !("unavailable" in behind.line)) {
    // The line runs to today's week while the cycle runs.
    assert.equal(behind.line.weeks[behind.line.weeks.length - 1].week, "2025-10-20");
  }
  const ahead = paceView({ phase, today: "2025-10-26", pace: { ...DEMO_PACE, visits: 25 }, fallbackPairs: 0, fallbackVisits: null });
  assert.equal(tile2(ahead, phase, 0).line, "visits · on an even pace");
});

test("tile 2: no pairs approved, no cycle, and visit_pace() not on the site yet", () => {
  const phase = cyclePhase<PhaseCycle>(DEMO_CYCLES, "2025-10-26");
  const empty = paceView({ phase, today: "2025-10-26", pace: { pairs: 0, visits: 0, steps: [] }, fallbackPairs: 0, fallbackVisits: null });
  assert.deepEqual(
    { headline: tile2(empty, phase, 2).headline, line: tile2(empty, phase, 2).line },
    { headline: "0 pairs", line: "approved in this cycle · 2 requests waiting" },
  );
  assert.equal(tile2(empty, phase, 0).line, "approved in this cycle");

  const none = cyclePhase<PhaseCycle>([], TODAY);
  const v = paceView({ phase: none, today: TODAY, pace: null, fallbackPairs: 0, fallbackVisits: null });
  assert.equal(tile2(v, none, 0).headline, "No cycle yet");

  const missing = paceView({ phase: demoPhase, today: TODAY, pace: { unavailable: "not-set-up" }, fallbackPairs: 34, fallbackVisits: 33 });
  assert.equal(missing.kind === "cycle" && "unavailable" in missing.line && missing.line.unavailable, "not-set-up");
  assert.equal(tile2(missing, demoPhase, 0).headline, "33 of 34");
});

// ------------------------------------------------------------------------------------------------ tile 3

const completion = (visits: number, taking_part: number | null, hidden: Record<string, string> = {}) => ({
  data: { teachers: 57, visits, taking_part, hidden },
});
const learning = (hours: number | null, hidden: Record<string, string> = {}) => ({
  data: { records: 0, with_times: 0, hours, teachers: null, hidden },
});
const alignment = (submitted: number | null, aligned: number | null, priority: string | null, hidden: Record<string, string> = {}) => ({
  data: { submitted, aligned, priority, hidden },
});

function demoFigures() {
  return [
    cycleFigures(FALL24, completion(18, 28), learning(34.8), alignment(18, 7, "Belonging")),
    cycleFigures(SPRING25, completion(26, 40), learning(49.9), alignment(26, 13, "Assessment Literacy")),
    cycleFigures(FALL25, completion(33, 51), learning(64.8), alignment(33, 10, "AI Adoption")),
  ];
}

test("tile 3, the demo (Now): 33 visits, up from 26; taking part, hours and priority for three cycles", () => {
  const figs = demoFigures();
  assert.deepEqual(figs.map((f) => f.visits.text), ["18", "26", "33"]);
  assert.deepEqual(figs.map((f) => f.takingPart.text), ["28", "40", "51"]);
  assert.deepEqual(figs.map((f) => f.hours.text), ["34.8", "49.9", "64.8"]);
  assert.deepEqual(figs.map((f) => f.priority.text), ["39%", "50%", "30%"]);
  assert.deepEqual(figs.map((f) => f.priorityName), ["Belonging", "Assessment Literacy", "AI Adoption"]);
  const t = tile3({ kind: "cycles", cycles: figs, strengths: { kind: "few" } }, demoPhase);
  assert.deepEqual(t, { id: 3, now: true, needs: null, label: null, headline: "33 visits", line: "up from 26" });
});

test("tile 3 with PD credit requests waiting (task 48): Needs you, so the demo opens on tile 3", () => {
  const figs = demoFigures();
  const t = tile3({ kind: "cycles", cycles: figs, strengths: { kind: "few" } }, demoPhase, 2);
  assert.equal(t.needs, "2 credit requests");
  assert.equal(tile3({ kind: "cycles", cycles: figs, strengths: { kind: "few" } }, demoPhase, 1).needs, "1 credit request");
  assert.equal(tile3({ kind: "cycles", cycles: figs, strengths: { kind: "few" } }, demoPhase, 0).needs, null);
  assert.equal(tile3({ kind: "cycles", cycles: figs, strengths: { kind: "few" } }, demoPhase, null).needs, null);
  // The demo: tile 4 is Now with 59 links to send, but tile 3 (Now, Needs you) comes first.
  const t4: TileModel = { id: 4, headline: "0 of 36", label: null, line: null, now: true, needs: "59 links" };
  const others = ([1, 2, 5] as const).map((id): TileModel => ({ id, headline: "", label: null, line: null, now: id === 5, needs: null }));
  assert.equal(pickOpenTile([...others, t, t4]), 3);
});

test("tile 3: down, the same, a first cycle, and no cycle ended", () => {
  const [a, b] = demoFigures();
  const down = [b, cycleFigures(FALL25, completion(20, 30), learning(10), alignment(20, 5, "AI Adoption"))];
  assert.equal(tile3({ kind: "cycles", cycles: down, strengths: { kind: "few" } }, demoPhase).line, "down from 26");
  const same = [b, cycleFigures(FALL25, completion(26, 30), learning(10), alignment(26, 5, "x"))];
  assert.equal(tile3({ kind: "cycles", cycles: same, strengths: { kind: "few" } }, demoPhase).line, "same as Spring 2025");
  assert.equal(tile3({ kind: "cycles", cycles: [a], strengths: { kind: "few" } }, demoPhase).line, "first cycle: nothing to compare yet");

  const running = cyclePhase<PhaseCycle>([FALL25], "2025-10-01");
  const none = tile3({ kind: "none-ended", running: running.running }, running);
  assert.equal(none.headline, "No cycle has ended");
  assert.equal(none.line, "Fall 2025 ends Dec 20, 2025");
});

test("tile 3's hidden values read as the functions name them, and a missing function as not set up", () => {
  const f = cycleFigures(
    FALL25,
    completion(9, null, { taking_part: "most" }),
    learning(null, { hours: "few" }),
    alignment(9, null, "AI Adoption", { aligned: "few" }),
  );
  assert.equal(f.takingPart.kind, "hidden");
  assert.equal(f.takingPart.text, "all but fewer than 5");
  assert.equal(f.hours.text, "fewer than 5");
  assert.equal(f.priority.text, "fewer than 5");

  const few = cycleFigures(FALL25, completion(3, null, { taking_part: "few" }), learning(null), alignment(null, null, "AI Adoption"));
  assert.equal(few.takingPart.text, "fewer than 5");
  assert.equal(few.priority.text, "fewer than 5");

  // Before 048: completion_totals has no taking_part.
  const old = cycleFigures(FALL25, { data: { teachers: 57, visits: 33 } }, { unavailable: "not-set-up" }, { unavailable: "error" });
  assert.equal(old.visits.text, "33");
  assert.equal(old.takingPart.text, NOT_SET_UP);
  assert.equal(old.hours.text, NOT_SET_UP);
  assert.equal(old.priority.text, "isn't available right now");

  const noPriority = cycleFigures({ ...FALL25, strategic_priority: null }, completion(33, 51), learning(64.8), alignment(33, null, null));
  assert.equal(noPriority.priority.text, "no priority set");
});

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
  assert.equal(v.otherLine, "The other ten: fewer than 5 each.");
  assert.deepEqual(strengthsView({ submitted: null }), { kind: "few" });
  assert.deepEqual(strengthsView({ unavailable: "not-set-up" }), { kind: "none", text: NOT_SET_UP });
});

// ------------------------------------------------------------------------------------------------ tile 4

const WAVE3 = { id: "w3", wave: 3, closes_at: null };
const WAVE2 = { id: "w2", wave: 2, closes_at: "2026-11-20T17:00:00Z" };

test("parseScanCounts", () => {
  assert.deepEqual(parseScanCounts({ status: "open", n: 0, headcount: 59, floor: 36, dimensions: null }), {
    status: "open",
    n: 0,
    headcount: 59,
    floor: 36,
  });
  assert.equal(parseScanCounts({ n: 0, headcount: 59, floor: 36 }), null);
});

test("tile 4, the demo (Now, Needs you 59 links): 0 of 36, answers needed · 59 links not sent", () => {
  const view = scanWindowView({
    open: { survey: WAVE3, counts: { status: "open", n: 0, headcount: 59, floor: 36 } },
    withEmail: 59,
    sent: 0,
    lastClosed: { survey: WAVE2, counts: { status: "released", n: 46, headcount: 53, floor: 32 } },
    anySurvey: true,
    demo: true,
    now: NOW,
  });
  assert.equal(view.kind, "open");
  if (view.kind === "open") assert.deepEqual(view.last, { wave: 2, n: 46, headcount: 53 });
  assert.deepEqual(tile4(view, true), {
    id: 4,
    label: null,
    now: true,
    needs: "59 links",
    headline: "0 of 36",
    line: "answers needed · 59 links not sent",
  });
});

test("tile 4: closing soon, enough answers, closed below the floor, nothing open, never", () => {
  const base = { withEmail: 59, lastClosed: null, anySurvey: true, demo: false, now: NOW };
  const soon = scanWindowView({
    ...base,
    sent: 59,
    open: { survey: { ...WAVE3, closes_at: "2026-12-18T23:59:59Z" }, counts: { status: "open", n: 20, headcount: 59, floor: 36 } },
  });
  const t = tile4(soon, false);
  assert.equal(t.needs, "closes in 5 days");
  assert.equal(t.line, "answers needed · closes in 5 days");

  const enough = scanWindowView({ ...base, sent: 59, open: { survey: WAVE3, counts: { status: "open", n: 40, headcount: 59, floor: 36 } } });
  assert.equal(tile4(enough, false).headline, "40 answers");
  assert.equal(tile4(enough, false).needs, "close it to release");
  // The demo school can't close a survey.
  assert.equal(tile4(enough, true).needs, null);

  const below = scanWindowView({
    ...base,
    sent: null,
    open: null,
    lastClosed: { survey: WAVE2, counts: { status: "below-floor", n: 20, headcount: 59, floor: 36 } },
  });
  assert.deepEqual([tile4(below, false).headline, tile4(below, false).line], ["No report", "wave 2 closed with 20 of 36 needed"]);

  const closed = scanWindowView({
    ...base,
    sent: null,
    open: null,
    lastClosed: { survey: WAVE2, counts: { status: "released", n: 46, headcount: 53, floor: 32 } },
  });
  assert.deepEqual([tile4(closed, false).headline, tile4(closed, false).line, tile4(closed, false).now], ["No scan open", "last: wave 2, 46 answered", false]);

  const never = scanWindowView({ ...base, sent: null, open: null, anySurvey: false });
  assert.equal(tile4(never, false).headline, "No Culture Scan yet");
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
    id: 5,
    needs: null,
    label: null,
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

const tile = (id: TileModel["id"], now: boolean, needs: string | null = null): TileModel => ({
  id,
  now,
  needs,
  headline: "",
  label: null,
  line: null,
});

test("which tile opens", () => {
  // The demo now: tile 3 Now, tile 4 Now and Needs you, tile 5 Now → tile 4.
  assert.equal(pickOpenTile([tile(1, false), tile(2, false), tile(3, true), tile(4, true, "59 links"), tile(5, true)]), 4);
  // With task 48's credit requests: tile 3 Now and Needs you comes first.
  assert.equal(pickOpenTile([tile(1, false), tile(2, false), tile(3, true, "2 requests"), tile(4, true, "59 links"), tile(5, true)]), 3);
  // A Now cycle tile, nothing needing you.
  assert.equal(pickOpenTile([tile(1, false), tile(2, true), tile(3, false), tile(4, true), tile(5, true)]), 2);
  // Needs you without Now doesn't open a tile.
  assert.equal(pickOpenTile([tile(1, false, "2 pairing requests"), tile(2, false), tile(3, false), tile(4, true), tile(5, true)]), 4);
  assert.equal(pickOpenTile([tile(1, false), tile(2, false), tile(3, false), tile(4, false), tile(5, true)]), 5);
  assert.equal(pickOpenTile([tile(1, false), tile(2, false), tile(3, false), tile(4, false), tile(5, false)]), 1);
});
