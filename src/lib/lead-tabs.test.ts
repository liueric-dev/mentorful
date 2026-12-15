// Run with `npm test`. The leadership page's tabs (task 50): which tab opens, the status lines, the four shares and
// their captions (the demo's numbers, read from a throwaway database built from the scripts, and the hidden cases),
// the district line, the pace's month rows and week cells, the grid's labels, the never-paired groups, the Plan's
// counts and the suggestions' tags. The demo's "today" is 2025-12-22 (DEMO_TODAY).
import { test } from "node:test";
import assert from "node:assert/strict";
import { cyclePhase, type PhaseCycle } from "./cycle-phase.ts";
import type { Mixing } from "./lead-tiles.ts";
import {
  answeredHeading,
  approvalsStatus,
  belowFloorLine,
  changeText,
  crossShare,
  cycleLabel,
  cycleStatus,
  cycleWeek,
  departmentGrid,
  deptShort,
  districtLine,
  labelLine,
  leadDate,
  loggedShare,
  monthRows,
  neverGroups,
  notPairedLine,
  openTab,
  openWaveLines,
  paceText,
  planNext,
  planStatus,
  priorityCaption,
  priorityShare,
  releasedRecently,
  scanStatus,
  shade,
  shareBars,
  shareCaption,
  shareText,
  suggestionTags,
  tookPartShare,
  weekCells,
} from "./lead-tabs.ts";

const TODAY = "2025-12-22";
const cyc = (id: string, name: string, starts_at: string | null, ends_at: string | null, status = "complete") => ({
  id,
  name,
  status,
  starts_at,
  ends_at,
});
const FALL24 = cyc("fall24", "Fall 2024", "2024-09-03", "2024-12-20");
const SPRING25 = cyc("spring25", "Spring 2025", "2025-01-21", "2025-05-30");
const FALL25 = cyc("fall25", "Fall 2025", "2025-09-01", "2025-12-20", "active");
const DEMO = [FALL24, SPRING25, FALL25];

// What the demo lead's calls return on a throwaway database with 015-053 applied (052 freezes 57 teachers).
const COMPLETION = {
  fall24: { teachers: 57, taking_part: 28, visits: 18, hidden: {} },
  spring25: { teachers: 57, taking_part: 40, visits: 26, hidden: {} },
  fall25: { teachers: 57, taking_part: 51, visits: 33, hidden: {} },
};
const PACE = {
  fall24: {
    pairs: 18,
    visits: 18,
    steps: [
      { week: "2024-10-14", visits: 5 },
      { week: "2024-11-04", visits: 10 },
      { week: "2024-11-25", visits: 15 },
    ],
  },
  spring25: { pairs: 26, visits: 26, steps: [] },
  fall25: {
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
  },
};
const ALIGNMENT = {
  fall24: { submitted: 18, aligned: 7, priority: "Belonging", hidden: {} },
  spring25: { submitted: 26, aligned: 13, priority: "Assessment Literacy", hidden: {} },
  fall25: { submitted: 33, aligned: 10, priority: "AI Adoption", hidden: {} },
};
const LEARNING_FALL25 = { records: 33, with_times: 33, hours: 64.8, teachers: 51, hidden: {} };

const DEPARTMENTS: [string, number][] = [
  ["Arts", 5],
  ["English", 10],
  ["History", 5],
  ["Learning Support", 5],
  ["Math", 10],
  ["PE/Health", 4],
  ["Science", 10],
  ["Technology", 3],
  ["World Languages", 5],
];
// The demo's 12 never-paired department pairs (the spec's list).
const NEVER: [string, string][] = [
  ["Arts", "Technology"],
  ["English", "Technology"],
  ["PE/Health", "Technology"],
  ["Science", "Technology"],
  ["Arts", "World Languages"],
  ["English", "World Languages"],
  ["Learning Support", "World Languages"],
  ["PE/Health", "World Languages"],
  ["Arts", "History"],
  ["English", "Learning Support"],
  ["Learning Support", "Science"],
  ["Math", "PE/Health"],
];

function demoMix(): Mixing {
  const names = DEPARTMENTS.map(([n]) => n);
  const never = new Set(NEVER.map(([a, b]) => `${a}|${b}`));
  const edges = [];
  for (let i = 0; i < names.length; i++)
    for (let j = i + 1; j < names.length; j++)
      if (!never.has(`${names[i]}|${names[j]}`)) edges.push({ a: names[i], b: names[j], pairs: ((i + j) % 6) + 1 });
  return {
    departments: DEPARTMENTS.map(([name, teachers]) => ({ name, teachers })),
    edges,
    inside: Object.fromEntries(names.map((n) => [n, 1])),
    never: NEVER,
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

const data = (d: unknown) => ({ data: d });

// ------------------------------------------------------------------------------------------------ tabs and lines

test("which tab opens: ?tab=, old ?tile= links, else This cycle while a cycle runs or just ended, else Plan", () => {
  const demo = cyclePhase<PhaseCycle>(DEMO, TODAY);
  assert.equal(openTab(undefined, undefined, demo), "cycle"); // the demo opens on This cycle
  assert.equal(openTab("approvals", undefined, demo), "approvals");
  assert.equal(openTab(["scan"], "1", demo), "scan");
  assert.equal(openTab("nonsense", undefined, demo), "cycle");
  assert.equal(openTab(undefined, "1", demo), "plan");
  assert.equal(openTab(undefined, "2", demo), "cycle");
  assert.equal(openTab(undefined, "3", demo), "cycle");
  assert.equal(openTab(undefined, "4", demo), "scan");
  assert.equal(openTab(undefined, "5", demo), "scan");
  // Running: This cycle. More than 42 days after the end: Plan. No cycles: Plan.
  assert.equal(openTab(null, null, cyclePhase<PhaseCycle>(DEMO, "2025-10-01")), "cycle");
  assert.equal(openTab(null, null, cyclePhase<PhaseCycle>(DEMO, "2026-03-01")), "plan");
  assert.equal(openTab(null, null, cyclePhase<PhaseCycle>([], TODAY)), "plan");
});

test("dates leave the year out unless more than a year away, with a non-breaking space", () => {
  assert.equal(leadDate("2025-12-20", TODAY), "Dec 20");
  assert.equal(leadDate("2026-11-20T17:00:00+00:00", TODAY), "Nov 20");
  assert.equal(leadDate("2025-01-08", TODAY), "Jan 8");
  assert.equal(leadDate("2024-12-20", TODAY), "Dec 20, 2024");
  assert.equal(leadDate(null, TODAY), "");
  assert.equal(cycleLabel(FALL24), "SEP ’24");
  assert.equal(cycleLabel(SPRING25), "JAN ’25");
  assert.equal(cycleLabel({ name: "Pilot", starts_at: null }), "Pilot");
  assert.equal(labelLine(DEMO), "SEP ’24 Fall 2024 · JAN ’25 Spring 2025 · SEP ’25 Fall 2025");
});

test("tab status lines", () => {
  assert.equal(planStatus(null, 0, 57, TODAY), "Next cycle not set up yet");
  assert.equal(planStatus({ name: "Spring 2026", starts_at: "2026-01-12" }, 4, 57, TODAY), "Spring 2026 starts Jan 12 · 4 of 57 paired");

  assert.equal(cycleStatus(FALL25, false, TODAY), "Fall 2025 · ended Dec 20");
  assert.equal(cycleStatus(FALL25, true, "2025-10-01"), "Fall 2025 · week 5 of 16");
  assert.deepEqual(cycleWeek(FALL25, "2025-09-01"), { week: 1, of: 16 });
  assert.deepEqual(cycleWeek(FALL25, "2025-12-20"), { week: 16, of: 16 });
  assert.equal(cycleStatus(null, false, TODAY), "No cycle yet");

  const wave2 = { wave: 2, closes_at: "2026-11-20T17:00:00+00:00" };
  assert.equal(
    scanStatus({ open: { wave: 3, notSent: 59, n: 0, floor: 36 }, recent: null, lastClosed: wave2 }, TODAY),
    "Wave 3 open · 59 links to send",
  );
  assert.equal(scanStatus({ open: { wave: 3, notSent: 1, n: 0, floor: 36 }, recent: null, lastClosed: null }, TODAY), "Wave 3 open · 1 link to send");
  assert.equal(
    scanStatus({ open: { wave: 3, notSent: 0, n: 12, floor: 36 }, recent: null, lastClosed: null }, TODAY),
    "Wave 3 open · 12 of 36 answered",
  );
  assert.equal(
    scanStatus({ open: null, recent: { wave: 2, headline: "Structural up" }, lastClosed: wave2 }, TODAY),
    "Wave 2 · Structural up",
  );
  assert.equal(scanStatus({ open: null, recent: null, lastClosed: wave2 }, TODAY), "Wave 2 · closed Nov 20");
  assert.equal(scanStatus({ open: null, recent: null, lastClosed: null }, TODAY), "No Culture Scan yet");
  const now = new Date("2026-12-14T15:00:00Z");
  assert.equal(releasedRecently("2026-11-20T17:00:00+00:00", now), true);
  assert.equal(releasedRecently("2026-10-20T17:00:00+00:00", now), false);
  assert.equal(releasedRecently("2026-12-20T17:00:00+00:00", now), false);

  assert.equal(approvalsStatus(0, 2), "PD hours from 2 teachers");
  assert.equal(approvalsStatus(1, 1), "1 pairing suggestion · PD hours from 1 teacher");
  assert.equal(approvalsStatus(3, 0), "3 pairing suggestions");
  assert.equal(approvalsStatus(0, null), "Nothing waiting");
});

// ------------------------------------------------------------------------------------------------ shares

test("the demo's four shares, captions and bars", () => {
  const ids = ["fall24", "spring25", "fall25"] as const;
  const took = ids.map((id) => tookPartShare(data(COMPLETION[id])));
  assert.deepEqual(took.map(shareText), ["49%", "70%", "89%"]);
  assert.equal(shareCaption(took[2], took[1], ["teacher", "teachers"]), "51 of 57 teachers · up from 70%");

  const logged = ids.map((id) => loggedShare(PACE[id]));
  assert.deepEqual(logged.map(shareText), ["100%", "100%", "97%"]);
  assert.equal(shareCaption(logged[2], logged[1], ["pair", "pairs"]), "33 of 34 pairs · down from 100%");

  const mix = demoMix();
  const cross = ids.map((id) => crossShare(mix, id));
  assert.deepEqual(cross.map(shareText), ["94%", "100%", "26%"]);
  assert.equal(shareCaption(cross[2], cross[1], ["pair", "pairs"]), "9 of 34 pairs · down from 100%");

  const prio = ids.map((id) => priorityShare(data(ALIGNMENT[id]), null));
  assert.deepEqual(
    prio.map((p) => `${p.priority} ${shareText(p.share)}`),
    ["Belonging 39%", "Assessment Literacy 50%", "AI Adoption 30%"],
  );
  assert.equal(priorityCaption(prio[2], prio[1]), "10 of 33 visits · a new priority");
  assert.equal(priorityCaption(prio[2], { priority: "ai  adoption", share: prio[1].share }), "10 of 33 visits");

  const bars = shareBars(DEMO, took);
  assert.deepEqual(
    bars.map((b) => [b.label, b.pct, b.current]),
    [
      ["SEP ’24", 49, false],
      ["JAN ’25", 70, false],
      ["SEP ’25", 89, true],
    ],
  );

  assert.equal(
    districtLine(data(COMPLETION.fall25), data(LEARNING_FALL25)),
    "33 visits, 51 teachers took part, 64.8 hours of peer learning (about 1.3 hours each).",
  );
});

test("hidden and missing shares: their text, no bar, no comparison against them, never a divide by zero", () => {
  const hidden = tookPartShare(data({ teachers: 57, taking_part: null, visits: 3, hidden: { taking_part: "few" } }));
  assert.deepEqual(hidden, { kind: "hidden", text: "fewer than 5" });
  const most = tookPartShare(data({ teachers: 57, taking_part: null, hidden: { taking_part: "most" } }));
  assert.equal(shareText(most), "all but fewer than 5");
  const now = tookPartShare(data({ teachers: 57, taking_part: 30, hidden: {} }));
  // The earlier figure is hidden: no up or down.
  assert.equal(shareCaption(now, hidden, ["teacher", "teachers"]), "30 of 57 teachers");
  assert.equal(shareCaption(hidden, now, ["teacher", "teachers"]), "fewer than 5");
  assert.equal(shareCaption(now, undefined, ["teacher", "teachers"]), "30 of 57 teachers · first cycle: nothing to compare yet");
  assert.equal(shareCaption(now, now, ["teacher", "teachers"]), "30 of 57 teachers · same as 53%");
  assert.equal(shareBars([FALL25], [hidden])[0].pct, null);

  // No pairs, no teachers: "—".
  assert.equal(shareText(loggedShare({ pairs: 0, visits: 0, steps: [] })), "—");
  assert.equal(shareText(tookPartShare(data({ teachers: 0, taking_part: 0, hidden: {} }))), "—");
  assert.equal(shareText(crossShare(demoMix(), "nope")), "—");
  // Not set up yet: 048 without taking_part, or a function missing.
  assert.equal(shareText(tookPartShare(data({ teachers: 57, visits: 3 }))), "not set up on this site yet");
  assert.equal(shareText(loggedShare({ unavailable: "not-set-up" })), "not set up on this site yet");
  assert.equal(shareText(tookPartShare({ unavailable: "error" })), "isn't available right now");

  // Priority: none set, hidden aligned, too few records.
  assert.deepEqual(priorityShare(data({ submitted: 10, aligned: null, priority: null, hidden: {} }), null).share, {
    kind: "none",
    text: "No priority set",
  });
  assert.equal(shareText(priorityShare(data({ submitted: 10, aligned: null, priority: "X", hidden: { aligned: "most" } }), null).share), "all but fewer than 5");
  assert.equal(shareText(priorityShare(data({ submitted: null, aligned: null, priority: "X", hidden: {} }), null).share), "fewer than 5");

  // The district line leaves hidden parts out.
  assert.equal(
    districtLine(data({ visits: 4, taking_part: null, hidden: { taking_part: "few" } }), data({ hours: null })),
    "4 visits.",
  );
  assert.equal(districtLine({ unavailable: "error" }, { unavailable: "not-set-up" }), null);
});

// ------------------------------------------------------------------------------------------------ the pace

test("the demo's pace rows once Fall 2025 has ended, and its week cells", () => {
  const rows = monthRows({ pace: PACE.fall25, starts: "2025-09-01", ends: "2025-12-20", today: TODAY, ended: true });
  assert.deepEqual(
    rows.map((r) => `${r.label}: ${r.count} · ${r.even}${r.tail ?? ""}`),
    ["September: 5+ · 9", "October: 15+ · 19", "November: 25+ · 28", "Dec 20 (end): 33 · 34, 1 short"],
  );
  const { cells, months } = weekCells(PACE.fall25, "2025-09-01", "2025-12-20", TODAY);
  assert.equal(cells.length, 16);
  assert.deepEqual(
    cells.filter((c) => c.filled).map((c) => c.week),
    ["2025-09-15", "2025-10-06", "2025-10-20", "2025-11-10", "2025-11-24", "2025-12-08"],
  );
  assert.equal(cells.some((c) => c.future), false);
  assert.deepEqual(months, [
    { label: "SEP", span: 5 },
    { label: "OCT", span: 4 },
    { label: "NOV", span: 4 },
    { label: "DEC", span: 3 },
  ]);
  const t = paceText({ pace: PACE.fall25, cycle: FALL25, today: TODAY, ended: true, even: null });
  assert.equal(t.line, "pairs logged their visit. Fall 2025 ended Dec 20, 1 pair short.");
  assert.equal(t.unit, "of 34");
  assert.equal(t.left, null);
  assert.match(t.note, /The total is exact\.$/);
});

test("while a cycle runs: months ended so far, today's exact row, the end row's dash, weeks to come", () => {
  const today = "2025-11-05";
  const pace = { pairs: 34, visits: 17, steps: PACE.fall25.steps.slice(0, 3) };
  const rows = monthRows({ pace, starts: "2025-09-01", ends: "2025-12-20", today, ended: false });
  assert.deepEqual(
    rows.map((r) => `${r.label}: ${r.count} · ${r.even}`),
    ["September: 5+ · 9", "October: 15+ · 19", "Today Nov 5: 17 · 20", "Dec 20 (end): — · 34"],
  );
  assert.equal(rows[3].fill, null);
  const { cells } = weekCells(pace, "2025-09-01", "2025-12-20", today);
  assert.equal(cells.filter((c) => c.future).length, 6); // Nov 10 … Dec 15
  const t = paceText({ pace, cycle: FALL25, today, ended: false, even: 20 });
  assert.equal(t.line, "pairs have logged their visit · 3 behind an even pace today");
  assert.equal(t.left, "17 pairs still to visit, about 7 weeks left");
  const on = paceText({ pace, cycle: FALL25, today: "2025-12-14", ended: false, even: 17 });
  assert.equal(on.line, "pairs have logged their visit · on an even pace");
  assert.equal(on.left, "17 pairs still to visit, about 1 week left");
  // A month with no step yet reads "under 5".
  const early = monthRows({ pace: { pairs: 34, visits: 2, steps: [] }, starts: "2025-09-01", ends: "2025-12-20", today: "2025-10-02", ended: false });
  assert.equal(early[0].count, "under 5");
});

// ------------------------------------------------------------------------------------------------ the grid and Plan

test("the grid's short labels, shades and the demo's never-paired groups", () => {
  assert.deepEqual(
    DEPARTMENTS.map(([n]) => deptShort(n)),
    ["ARTS", "ENGL", "HIST", "LS", "MATH", "PE", "SCIE", "TECH", "WL"],
  );
  assert.deepEqual([0, 1, 4, 5, 6, 9].map(shade), [0, 1, 4, 5, 6, 6]);
  const grid = departmentGrid(demoMix());
  assert.equal(grid.departments[0].name, "Arts");
  assert.equal(grid.rows.length, 9);
  assert.equal(grid.rows[8].length, 9);
  assert.equal(grid.rows.flat().filter((c) => c.never).length, 12);
  assert.equal(grid.rows[7][0].never, true); // Technology × Arts
  assert.equal(grid.rows[2][2].inside, true);

  assert.deepEqual(neverGroups(NEVER), [
    { department: "Technology", partners: ["Arts", "English", "PE/Health", "Science"] },
    { department: "World Languages", partners: ["Arts", "English", "Learning Support", "PE/Health"] },
    { department: "Arts", partners: ["History"] },
    { department: "English", partners: ["Learning Support"] },
    { department: "Learning Support", partners: ["Science"] },
    { department: "PE/Health", partners: ["Math"] },
  ]);
});

const P = (id: string, department: string | null, last = id) => ({ id, first_name: id.toUpperCase(), last_name: last, department });

test("Plan's next cycle: paired, suggestions from those not yet paired, who's left and the never-paired", () => {
  const teachers = [P("a", "Art"), P("b", "Art"), P("c", "Math"), P("d", "Math"), P("e", null)];
  const plan = planNext({
    teachers,
    approved: [{ host_id: "a", visitor_id: "c" }],
    pending: [
      { id: "s1", host_id: "b", visitor_id: "d", requested_by: "b", cycle_id: "n", created_at: null },
      { id: "s2", host_id: "d", visitor_id: "b", requested_by: "b", cycle_id: "n", created_at: null },
      // A paired requester doesn't count.
      { id: "s3", host_id: "a", visitor_id: "e", requested_by: "a", cycle_id: "n", created_at: null },
    ],
    everUnpaired: [P("b", "Art"), P("e", null)],
  });
  assert.equal(plan.paired, 2);
  assert.equal(plan.teachers, 5);
  assert.equal(plan.suggested, 1);
  assert.deepEqual(
    plan.notPaired.map((t) => t.id),
    ["b", "d", "e"],
  );
  assert.equal(plan.neverPaired, 2);
  assert.equal(plan.neverSuggested, 1);
  assert.equal(plan.byDepartment, null);
  assert.equal(notPairedLine(2, 1, false), "2 of them have never been paired; 1 of those has now suggested a partner.");
  assert.equal(notPairedLine(1, 0, true), "By department. 1 of them has never been paired.");
  assert.equal(notPairedLine(0, 0, false), null);

  const many = Array.from({ length: 13 }, (_, i) => P(`t${i}`, i < 7 ? "Art" : "Math"));
  const big = planNext({ teachers: many, approved: [], pending: [], everUnpaired: [] });
  assert.deepEqual(big.byDepartment, [
    { department: "Art", n: 7, of: 7 },
    { department: "Math", n: 6, of: 6 },
  ]);
});

test("a suggestion's tags: the department tag, then the first-cycle tag, the requester first", () => {
  const mix = { ...demoMix(), unpaired: [P("hana", "Arts"), P("owen", "History")] };
  const hana = P("hana", "Arts", "Sato");
  const owen = P("owen", "History", "Perez");
  const ben = P("ben", "Arts", "Sullivan");
  const maya = P("maya", "Math", "Okafor");
  assert.deepEqual(suggestionTags({ requester: owen, other: hana, mix }), [
    { text: "Arts and History have never paired", tone: "teal" },
    { text: "OWEN’s first cycle", tone: "teal" },
  ]);
  assert.deepEqual(suggestionTags({ requester: ben, other: hana, mix }), [
    { text: "Same department", tone: "grey" },
    { text: "HANA’s first cycle", tone: "teal" },
  ]);
  assert.deepEqual(suggestionTags({ requester: maya, other: ben, mix }), []);
});

// ------------------------------------------------------------------------------------------------ Culture Scan

test("the Culture Scan block's words", () => {
  assert.equal(answeredHeading(0, 36), "0 people have answered · 36 needed for a report");
  assert.equal(answeredHeading(1, 36), "1 person has answered · 36 needed for a report");
  assert.deepEqual(openWaveLines({ n: 0, floor: 36, notSent: 59, closesInDays: null, demo: true }), [
    "Answers stay hidden until the wave closes. 59 links not sent yet.",
  ]);
  assert.deepEqual(openWaveLines({ n: 30, floor: 36, notSent: 0, closesInDays: 3, demo: false }), [
    "Answers stay hidden until the wave closes.",
    "It closes in 3 days and needs 6 more answers for a report.",
  ]);
  assert.equal(
    openWaveLines({ n: 40, floor: 36, notSent: 0, closesInDays: 3, demo: false })[1],
    "Enough answers for a report. Close it on the Culture Scan screen to release it.",
  );
  assert.equal(belowFloorLine(3, 12, 36), "Wave 3 closed with 12 answers; it needed 36, so there is no report.");
  assert.equal(changeText("up", 0.5087), "Up 0.51");
  assert.equal(changeText("down", -0.2), "Down 0.20");
  assert.equal(changeText("within noise", 0.05), "within noise");
});
