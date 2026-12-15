/**
 * The leadership page's five tiles (requirement D9, task 47): what each tile and its view show, worked out from
 * what the page loaded. Pure, so `npm test` covers every state on the "every state" board.
 *
 * One tile per moment in a principal's year, in year order, never moving:
 *   1. Before a cycle: who should work with whom?       (pairings across departments; not hidden, P1's note)
 *   2. During a cycle: are we on pace?                   (visit_pace(), 048: steps of 5, D10)
 *   3. At the end of a cycle: what do I tell staff?      (completion_totals, professional_learning_totals,
 *                                                          strategic_alignment, school_themes; three cycles)
 *   4. In the Culture Scan window: will enough answer?   (culture_scan_aggregate's count, links sent)
 *   5. Once a year: is our culture changing?             (the latest released wave against the one before)
 *
 * "Now" marks the moment the school is in (cycle-phase.ts for 1-3; an open survey for 4; 42 days after a wave's
 * close for 5). "Needs you" marks a tile only where a screen lets the lead act, and says what. The page opens on
 * `pickOpenTile`'s choice. Hidden values read as the database names them ("fewer than 5", "all but fewer than 5").
 */

import { PHASE_WINDOW_DAYS, daysBetween, type CyclePhase, type PhaseCycle } from "./cycle-phase.ts";
import { showCycleDate } from "./cycles.ts";
import { HIDDEN_LABEL, wholePercent, type HiddenReason } from "./admin-metrics.ts";
import { compareWaves, type DimensionChange, type WaveComparison } from "./report/compare.ts";
import { DIMENSION_LABEL, type Dimension, type ReportStats } from "./report/stats.ts";
import type { ReportSurvey } from "./report/load.ts";
import type { SchoolThemes } from "./school-themes.ts";
import { creditNeeds } from "./pd-credit.ts";

export type TileId = 1 | 2 | 3 | 4 | 5;
export const TILE_IDS: readonly TileId[] = [1, 2, 3, 4, 5];

export const TILE_MOMENT: Record<TileId, string> = {
  1: "Before a cycle",
  2: "During a cycle",
  3: "End of a cycle",
  4: "Culture Scan window",
  5: "Once a year",
};

export const TILE_QUESTION: Record<TileId, string> = {
  1: "Who should work with whom?",
  2: "Are we on pace?",
  3: "What do I tell staff and the district?",
  4: "Will enough teachers answer?",
  5: "Is our culture changing?",
};

/** What a tile shows in the strip: one headline, a label under it, a line, and its tags. */
export type TileModel = {
  id: TileId;
  headline: string;
  /** Under the headline (e.g. "department pairs never paired"), or null. */
  label: string | null;
  /** The tile's line. */
  line: string | null;
  now: boolean;
  /** "Needs you" with what, or null. */
  needs: string | null;
};

/** "not set up on this site yet" (a function not on live yet) or "isn't available right now" (any other error). */
export const NOT_SET_UP = "not set up on this site yet";
export const NOT_AVAILABLE = "isn't available right now";

export type Unavailable = { unavailable: "not-set-up" | "error" };

export function unavailableText(u: Unavailable): string {
  return u.unavailable === "not-set-up" ? NOT_SET_UP : NOT_AVAILABLE;
}

const WORDS = [
  "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty",
];

/** 3 → "three"; above twenty, digits. */
export function numberWord(n: number): string {
  return Number.isInteger(n) && n >= 0 && n < WORDS.length ? WORDS[n] : String(n);
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** "Dec 20" for a `YYYY-MM-DD`. */
export function shortDate(value: string | null): string | null {
  const full = showCycleDate(value);
  return full ? full.replace(/, \d{4}$/, "") : null;
}

// ------------------------------------------------------------------------------------------------ tile 1

export type MixTeacher = { id: string; first_name: string | null; last_name: string | null; department: string | null };
export type MixPairing = { id: string; cycle_id: string | null; host_id: string; visitor_id: string };

export type DeptEdge = { a: string; b: string; pairs: number };

export type Mixing = {
  /** Departments with at least one teacher, most teachers first (then name). */
  departments: { name: string; teachers: number }[];
  /** Department pairs that have worked together (approved pairings across two departments, every cycle). */
  edges: DeptEdge[];
  /** Pairs inside each department, every cycle. */
  inside: Record<string, number>;
  /** Department pairs never paired, "A – B" by name. */
  never: [string, string][];
  /** Pairs across departments per cycle that has pairs, oldest first. */
  perCycle: { cycleId: string; name: string; across: number; total: number }[];
  /** Teachers in no approved pairing of any cycle. */
  unpaired: MixTeacher[];
  teachers: number;
  /** Teachers with no department. */
  unassigned: number;
  /** Whether mixing can be shown: at least 2 departments, and no more than half the teachers without one. */
  ready: boolean;
};

const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const pairKey = (a: string, b: string) => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);

/**
 * Who has worked with whom, by department: the school's teachers (`faculty_directory`, role teacher) and its
 * approved pairings of every cycle (`cycles` oldest first, for the per-cycle bars). A pairing with a person not on
 * the list (say, someone since made a lead) or without a department counts in the totals only.
 */
export function departmentMixing(
  teachers: readonly MixTeacher[],
  pairings: readonly MixPairing[],
  cycles: readonly { id: string; name: string }[],
): Mixing {
  const dept = new Map(teachers.map((t) => [t.id, t.department?.trim() || null]));
  const counts = new Map<string, number>();
  for (const t of teachers) {
    const d = dept.get(t.id);
    if (d) counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  const departments = [...counts.entries()]
    .map(([name, n]) => ({ name, teachers: n }))
    .sort((a, b) => b.teachers - a.teachers || byName(a.name, b.name));

  const edgeCounts = new Map<string, number>();
  const inside: Record<string, number> = {};
  for (const d of counts.keys()) inside[d] = 0;
  const perCycleMap = new Map<string, { across: number; total: number }>();
  const paired = new Set<string>();
  for (const p of pairings) {
    paired.add(p.host_id);
    paired.add(p.visitor_id);
    const a = dept.get(p.host_id) ?? null;
    const b = dept.get(p.visitor_id) ?? null;
    const across = a !== null && b !== null && a !== b;
    if (p.cycle_id) {
      const c = perCycleMap.get(p.cycle_id) ?? { across: 0, total: 0 };
      c.total += 1;
      if (across) c.across += 1;
      perCycleMap.set(p.cycle_id, c);
    }
    if (a !== null && b !== null) {
      if (a === b) inside[a] = (inside[a] ?? 0) + 1;
      else edgeCounts.set(pairKey(a, b), (edgeCounts.get(pairKey(a, b)) ?? 0) + 1);
    }
  }

  const edges = [...edgeCounts.entries()]
    .map(([k, pairs]) => {
      const [a, b] = k.split("\u0000");
      return { a, b, pairs };
    })
    .sort((x, y) => byName(x.a, y.a) || byName(x.b, y.b));

  const names = [...counts.keys()].sort(byName);
  const never: [string, string][] = [];
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      if (!edgeCounts.has(pairKey(names[i], names[j]))) never.push([names[i], names[j]]);
    }
  }

  const perCycle = cycles
    .filter((c) => perCycleMap.has(c.id))
    .map((c) => ({ cycleId: c.id, name: c.name, ...(perCycleMap.get(c.id) as { across: number; total: number }) }));

  const unassigned = teachers.filter((t) => !dept.get(t.id)).length;
  const unpaired = teachers
    .filter((t) => !paired.has(t.id))
    .sort(
      (a, b) =>
        byName(a.department ?? "￿", b.department ?? "￿") ||
        byName(a.last_name ?? "", b.last_name ?? "") ||
        byName(a.first_name ?? "", b.first_name ?? ""),
    );

  return {
    departments,
    edges,
    inside,
    never,
    perCycle,
    unpaired,
    teachers: teachers.length,
    unassigned,
    ready: departments.length >= 2 && unassigned * 2 <= teachers.length,
  };
}

/** One department, for the chips: its teachers, pairs inside, the departments it has never worked with, and its
 * most frequent partners (up to three, most pairs first, then name). */
export function departmentFocus(mix: Mixing, name: string) {
  const d = mix.departments.find((x) => x.name === name);
  if (!d) return null;
  const never = mix.never.filter(([a, b]) => a === name || b === name).map(([a, b]) => (a === name ? b : a));
  const often = mix.edges
    .filter((e) => e.a === name || e.b === name)
    .map((e) => ({ name: e.a === name ? e.b : e.a, pairs: e.pairs }))
    .sort((x, y) => y.pairs - x.pairs || byName(x.name, y.name))
    .slice(0, 3);
  return { name, teachers: d.teachers, inside: mix.inside[name] ?? 0, never, often };
}

/** The department a `?dept=` names, if it is one of the school's. */
export function parseDept(param: string | string[] | undefined, mix: Mixing): string | null {
  if (typeof param !== "string") return null;
  return mix.departments.some((d) => d.name === param) ? param : null;
}

export function tile1(input: {
  mix: Mixing;
  phase: CyclePhase<PhaseCycle>;
  cycleCount: number;
  /** Approved pairs of the next cycle, when there is one. */
  nextPairs: number;
  /** Pending pairing requests (all cycles). */
  pending: number;
}): TileModel {
  const { mix, phase, pending } = input;
  const now = phase.nowTile === 1;
  // Pairing requests mark the running cycle's tile (2), else this one.
  const needs = pending > 0 && !phase.running ? `${pending} pairing ${plural(pending, "request", "requests")}` : null;
  const base = { id: 1 as const, now, needs };

  if (input.cycleCount === 0) {
    return {
      ...base,
      headline: `${mix.teachers} ${plural(mix.teachers, "teacher", "teachers")}`,
      label: `in ${mix.departments.length} ${plural(mix.departments.length, "department", "departments")} · no one paired yet`,
      line: "Create your first cycle",
    };
  }
  if (!mix.ready) {
    return {
      ...base,
      headline: "—",
      label: `${mix.unassigned} of ${mix.teachers} teachers have no department`,
      line: "Mixing shows once departments are set",
    };
  }
  if (now && phase.next) {
    const starts = showCycleDate(phase.next.starts_at);
    return {
      ...base,
      headline: `${input.nextPairs} ${plural(input.nextPairs, "pair", "pairs")}`,
      label: `approved for ${phase.next.name}${starts ? `, starting ${starts}` : ""}`,
      line: `${mix.never.length} department ${plural(mix.never.length, "pair", "pairs")} never paired`,
    };
  }
  const latest = mix.perCycle[mix.perCycle.length - 1] ?? null;
  return {
    ...base,
    headline: String(mix.never.length),
    label: `department ${plural(mix.never.length, "pair", "pairs")} never paired`,
    line: latest ? `${latest.across} of ${latest.total} pairs crossed departments in ${latest.name}` : null,
  };
}

// ------------------------------------------------------------------------------------------------ tile 2

export type PaceStep = { week: string; visits: number };
export type Pace = { pairs: number; visits: number; steps: PaceStep[] };

/** visit_pace()'s answer (048), checked; null for anything else. */
export function parsePace(raw: unknown): Pace | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const int = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
  const pairs = int(r.pairs);
  const visits = int(r.visits);
  if (pairs === null || visits === null || !Array.isArray(r.steps)) return null;
  const steps: PaceStep[] = [];
  for (const s of r.steps) {
    const week = (s as Record<string, unknown> | null)?.week;
    const v = int((s as Record<string, unknown> | null)?.visits);
    if (typeof week !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(week) || v === null) return null;
    steps.push({ week, visits: v });
  }
  return { pairs, visits, steps };
}

/** The even pace: pairs × days gone ÷ the cycle's days, rounded (0 before it starts, all pairs once it ends). */
export function evenPace(pairs: number, starts: string | null, ends: string | null, today: string): number | null {
  if (!starts || !ends) return null;
  const total = daysBetween(starts, ends);
  if (!(total > 0)) return null;
  const gone = Math.min(Math.max(daysBetween(starts, today), 0), total);
  return Math.round((pairs * gone) / total);
}

/** The Monday of a `YYYY-MM-DD`'s week (UTC). */
export function mondayOf(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export type PaceWeek = { week: string; level: number };
export type FlatStretch = { from: string; weeks: number };

/**
 * The line, one point per week from the Monday of the cycle's start to the Monday of its end (or of today while
 * it runs), extended to the last step's week when a record was submitted later. Each week's level is the latest
 * step at or before it (0 before the first).
 */
export function paceWeeks(steps: readonly PaceStep[], starts: string, lastDay: string): PaceWeek[] {
  const first = mondayOf(starts);
  let last = mondayOf(lastDay);
  const lastStep = steps.length ? steps[steps.length - 1].week : null;
  if (lastStep && lastStep > last) last = lastStep;
  if (last < first) last = first;
  const out: PaceWeek[] = [];
  let level = 0;
  let i = 0;
  const sorted = [...steps].sort((a, b) => byName(a.week, b.week));
  while (i < sorted.length && sorted[i].week < first) level = sorted[i++].visits;
  for (let w = first; w <= last; w = addDays(w, 7)) {
    while (i < sorted.length && sorted[i].week <= w) level = sorted[i++].visits;
    out.push({ week: w, level });
  }
  return out;
}

/** Every stretch where the line stays level for 3 weeks or more (2 or more empty weeks between steps). */
export function flatStretches(weeks: readonly PaceWeek[], minWeeks = 3): FlatStretch[] {
  const out: FlatStretch[] = [];
  let start = 0;
  for (let i = 1; i <= weeks.length; i++) {
    if (i === weeks.length || weeks[i].level !== weeks[start].level) {
      const n = i - start;
      if (n >= minWeeks) out.push({ from: weeks[start].week, weeks: n });
      start = i;
    }
  }
  return out;
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** "mid-September", "late October", "early March" for a `YYYY-MM-DD`. */
export function partOfMonth(date: string): string {
  const day = Number(date.slice(8, 10));
  const month = MONTHS[Number(date.slice(5, 7)) - 1];
  if (day <= 10) return `early ${month}`;
  return day < 20 ? `mid-${month}` : `late ${month}`;
}

/** "The line was flat for three weeks from mid-September and for three weeks from late October." */
export function flatSentence(stretches: readonly FlatStretch[]): string | null {
  if (!stretches.length) return null;
  const parts = stretches.map((s) => `for ${numberWord(s.weeks)} weeks from ${partOfMonth(s.from)}`);
  const joined = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return `The line was flat ${joined}.`;
}

export type PaceView =
  | { kind: "no-cycle" }
  | {
      kind: "cycle";
      cycle: PhaseCycle;
      ended: boolean;
      pairs: number;
      visits: number;
      /** visit_pace() unavailable: the counts come from completion_totals() and the pairings read. */
      line: Unavailable | { weeks: PaceWeek[]; flats: FlatStretch[]; flatText: string | null };
      even: number | null;
      behind: number | null;
    };

export function paceView(input: {
  phase: CyclePhase<PhaseCycle>;
  today: string;
  pace: Pace | Unavailable | null;
  /** Fallbacks when visit_pace() is unavailable: approved pairs read, completion_totals().visits. */
  fallbackPairs: number;
  fallbackVisits: number | null;
}): PaceView {
  const c = input.phase.paceCycle;
  if (!c) return { kind: "no-cycle" };
  const ended = c !== input.phase.running;
  const pace = input.pace && !("unavailable" in input.pace) ? input.pace : null;
  const pairs = pace ? pace.pairs : input.fallbackPairs;
  const visits = pace ? pace.visits : (input.fallbackVisits ?? 0);
  const even = ended ? null : evenPace(pairs, c.starts_at, c.ends_at, input.today);
  const behind = even === null ? null : Math.max(even - visits, 0);
  let line: Unavailable | { weeks: PaceWeek[]; flats: FlatStretch[]; flatText: string | null };
  if (pace && c.starts_at) {
    const lastDay = ended ? (c.ends_at ?? input.today) : input.today;
    const weeks = paceWeeks(pace.steps, c.starts_at, c.ends_at && lastDay > c.ends_at ? c.ends_at : lastDay);
    const flats = flatStretches(weeks);
    line = { weeks, flats, flatText: flatSentence(flats) };
  } else {
    line =
      input.pace && "unavailable" in input.pace
        ? input.pace
        : { unavailable: input.pace === null ? "not-set-up" : "error" };
  }
  return { kind: "cycle", cycle: c, ended, pairs, visits, line, even, behind };
}

export function tile2(view: PaceView, phase: CyclePhase<PhaseCycle>, pending: number): TileModel {
  const now = phase.nowTile === 2;
  const needs = pending > 0 && phase.running ? `${pending} pairing ${plural(pending, "request", "requests")}` : null;
  const base = { id: 2 as const, now, needs, label: null };
  if (view.kind === "no-cycle") return { ...base, headline: "No cycle yet", line: "Pace shows once a cycle starts" };
  if (!view.ended && view.pairs === 0) {
    return {
      ...base,
      headline: "0 pairs",
      line: `approved in this cycle${pending > 0 ? ` · ${pending} ${plural(pending, "request", "requests")} waiting` : ""}`,
    };
  }
  const headline = `${view.visits} of ${view.pairs}`;
  if (view.ended) {
    const end = shortDate(view.cycle.ends_at);
    return { ...base, headline, line: `visits · ${view.cycle.name} ${end ? `ended ${end}` : "has ended"}` };
  }
  // P10: never "ahead".
  const line =
    view.behind === null
      ? "visits so far"
      : view.behind > 0
        ? `visits · ${view.behind} behind an even pace`
        : "visits · on an even pace";
  return { ...base, headline, line };
}

// ------------------------------------------------------------------------------------------------ tile 3

/** One figure of one cycle on tile 3: a number, a hidden band, or not available. */
export type Figure =
  | { kind: "value"; value: number; text: string }
  | { kind: "hidden"; text: string }
  | { kind: "none"; text: string };

export type CycleFigures = {
  cycle: PhaseCycle & { strategic_priority?: string | null };
  visits: Figure;
  takingPart: Figure;
  hours: Figure;
  priority: Figure;
  /** The cycle's priority, as alignment names it. */
  priorityName: string | null;
};

const value = (n: number, text = String(n)): Figure => ({ kind: "value", value: n, text });
const hiddenFig = (reason: unknown): Figure => ({
  kind: "hidden",
  text: reason === "most" ? HIDDEN_LABEL.most : reason === "secondary" ? HIDDEN_LABEL.secondary : HIDDEN_LABEL.few,
});
const none = (text: string): Figure => ({ kind: "none", text });
const unavailableFig = (u: Unavailable) => none(unavailableText(u));

export type RpcResult = { data: unknown } | Unavailable;

function obj(r: RpcResult): Record<string, unknown> | Unavailable {
  if ("unavailable" in r) return r;
  const d = r.data;
  return d && typeof d === "object" && !Array.isArray(d) ? (d as Record<string, unknown>) : { unavailable: "error" };
}

const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

/** Tile 3's four figures for one cycle, from the three functions' answers. */
export function cycleFigures(
  cycle: CycleFigures["cycle"],
  completion: RpcResult,
  learning: RpcResult,
  alignment: RpcResult,
): CycleFigures {
  const c = obj(completion);
  const l = obj(learning);
  const a = obj(alignment);

  let visits: Figure;
  let takingPart: Figure;
  if ("unavailable" in c) {
    visits = unavailableFig(c as Unavailable);
    takingPart = visits;
  } else {
    visits = isInt(c.visits) ? value(c.visits) : none(NOT_AVAILABLE);
    const hidden = (c.hidden ?? {}) as Record<string, unknown>;
    if (!("taking_part" in c)) takingPart = none(NOT_SET_UP);
    else if (c.taking_part === null) takingPart = hiddenFig(hidden.taking_part);
    else takingPart = isInt(c.taking_part) ? value(c.taking_part) : none(NOT_AVAILABLE);
  }

  let hours: Figure;
  if ("unavailable" in l) hours = unavailableFig(l as Unavailable);
  else if (l.hours === null) hours = hiddenFig(((l.hidden ?? {}) as Record<string, unknown>).hours);
  else hours = typeof l.hours === "number" && Number.isFinite(l.hours) ? value(l.hours, l.hours.toFixed(1)) : none(NOT_AVAILABLE);

  let priority: Figure;
  let priorityName: string | null = cycle.strategic_priority?.trim() || null;
  if ("unavailable" in a) priority = unavailableFig(a as Unavailable);
  else {
    priorityName = typeof a.priority === "string" && a.priority.trim() ? a.priority.trim() : priorityName;
    const hidden = (a.hidden ?? {}) as Record<string, unknown>;
    if (!priorityName) priority = none("no priority set");
    else if (a.submitted === null) priority = hiddenFig("few");
    else if (a.aligned === null) priority = hiddenFig(hidden.aligned);
    else if (isInt(a.submitted) && isInt(a.aligned) && a.submitted > 0 && a.aligned <= a.submitted) {
      priority = value(Math.round((a.aligned / a.submitted) * 100), wholePercent(a.aligned, a.submitted));
    } else priority = none(NOT_AVAILABLE);
  }

  return { cycle, visits, takingPart, hours, priority, priorityName };
}

export type StrengthsView =
  | { kind: "none"; text: string }
  | { kind: "few" }
  | { kind: "strengths"; shown: { tag: string; count: number }[]; otherLine: string | null };

/** "What teachers noticed in each other": the shown strengths, then "The other ten: fewer than 5 each". */
export function strengthsView(themes: SchoolThemes | Unavailable | null): StrengthsView {
  if (themes === null) return { kind: "none", text: NOT_AVAILABLE };
  if ("unavailable" in themes) return { kind: "none", text: unavailableText(themes) };
  if (themes.submitted === null) return { kind: "few" };
  const shown = themes.strengths.filter((s): s is { tag: string; count: number } => s.count !== null);
  const rest = themes.strengths.length - shown.length;
  return {
    kind: "strengths",
    shown,
    otherLine: rest > 0 ? `The other ${numberWord(rest)}: fewer than 5 each.` : null,
  };
}

export type CycleEndView =
  | { kind: "none-ended"; running: PhaseCycle | null }
  | { kind: "cycles"; cycles: CycleFigures[]; strengths: StrengthsView };

/**
 * `figures` oldest first, the latest ended cycle last (up to three). `creditWaiting` is the school's PD credit
 * requests waiting for a decision (task 48, H7; any cycle): "Needs you · 2 credit requests". Null or 0 adds no tag
 * (none waiting, or script 051 not on the site yet).
 */
export function tile3(view: CycleEndView, phase: CyclePhase<PhaseCycle>, creditWaiting: number | null = null): TileModel {
  const base = { id: 3 as const, now: phase.nowTile === 3, needs: creditNeeds(creditWaiting ?? 0), label: null };
  if (view.kind === "none-ended") {
    const end = view.running ? showCycleDate(view.running.ends_at) : null;
    return {
      ...base,
      headline: "No cycle has ended",
      line: view.running && end ? `${view.running.name} ends ${end}` : null,
    };
  }
  const latest = view.cycles[view.cycles.length - 1];
  const before = view.cycles.length > 1 ? view.cycles[view.cycles.length - 2] : null;
  if (latest.visits.kind !== "value") return { ...base, headline: "Visits", line: latest.visits.text };
  const v = latest.visits.value;
  let line: string;
  if (!before) line = "first cycle: nothing to compare yet";
  else if (before.visits.kind !== "value") line = `${before.cycle.name}: ${before.visits.text}`;
  else {
    const u = before.visits.value;
    line = v > u ? `up from ${u}` : v < u ? `down from ${u}` : `same as ${before.cycle.name}`;
  }
  return { ...base, headline: `${v} ${plural(v, "visit", "visits")}`, line };
}

// ------------------------------------------------------------------------------------------------ tile 4

/** A survey's counts from culture_scan_aggregate(): status, respondents, headcount and floor. */
export type ScanCounts = { status: "open" | "below-floor" | "released"; n: number; headcount: number; floor: number };

export function parseScanCounts(raw: unknown): ScanCounts | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.status !== "open" && r.status !== "below-floor" && r.status !== "released") return null;
  if (!isInt(r.n) || !isInt(r.headcount) || !isInt(r.floor)) return null;
  return { status: r.status, n: r.n, headcount: r.headcount, floor: r.floor };
}

export type ScanSurvey = { id: string; wave: number | null; closes_at: string | null };

export type ScanWindowInput = {
  /** The newest open survey, with its counts (or why they're missing). */
  open: { survey: ScanSurvey; counts: ScanCounts | Unavailable } | null;
  /** Roster members with an email, and how many of them have been sent a link (null: unknown). */
  withEmail: number;
  sent: number | null;
  /** The latest closed survey and its counts, if any. */
  lastClosed: { survey: ScanSurvey; counts: ScanCounts | Unavailable } | null;
  /** Whether the school has any survey at all. */
  anySurvey: boolean;
  demo: boolean;
  now: Date;
};

export type ScanWindowView =
  | { kind: "none" }
  | { kind: "closed"; lastClosed: NonNullable<ScanWindowInput["lastClosed"]> }
  | {
      kind: "open";
      survey: ScanSurvey;
      counts: ScanCounts | Unavailable;
      notSent: number | null;
      withEmail: number;
      sent: number | null;
      closesInDays: number | null;
      last: { wave: number | null; n: number; headcount: number } | null;
    };

export function scanWindowView(input: ScanWindowInput): ScanWindowView {
  if (input.open) {
    const closes = input.open.survey.closes_at;
    const closesInDays = closes ? Math.max(0, Math.ceil((Date.parse(closes) - input.now.getTime()) / 86_400_000)) : null;
    const lc = input.lastClosed;
    const last =
      lc && !("unavailable" in lc.counts) ? { wave: lc.survey.wave, n: lc.counts.n, headcount: lc.counts.headcount } : null;
    return {
      kind: "open",
      survey: input.open.survey,
      counts: input.open.counts,
      notSent: input.sent === null ? null : Math.max(input.withEmail - input.sent, 0),
      withEmail: input.withEmail,
      sent: input.sent,
      closesInDays,
      last,
    };
  }
  if (input.lastClosed) return { kind: "closed", lastClosed: input.lastClosed };
  return { kind: "none" };
}

export function tile4(view: ScanWindowView, demo: boolean): TileModel {
  const base = { id: 4 as const, label: null };
  if (view.kind === "none") {
    return { ...base, now: false, needs: null, headline: "No Culture Scan yet", line: "Start one from Culture Scan" };
  }
  if (view.kind === "closed") {
    const { survey, counts } = view.lastClosed;
    const wave = survey.wave === null ? "the last scan" : `wave ${survey.wave}`;
    if ("unavailable" in counts) return { ...base, now: false, needs: null, headline: "No scan open", line: unavailableText(counts) };
    if (counts.status === "below-floor") {
      return { ...base, now: false, needs: null, headline: "No report", line: `${wave} closed with ${counts.n} of ${counts.floor} needed` };
    }
    return { ...base, now: false, needs: null, headline: "No scan open", line: `last: ${wave}, ${counts.n} answered` };
  }

  const { counts, notSent, closesInDays } = view;
  if ("unavailable" in counts) return { ...base, now: true, needs: null, headline: "Scan open", line: unavailableText(counts) };
  const below = counts.n < counts.floor;
  let needs: string | null = null;
  if (notSent !== null && notSent > 0) needs = `${notSent} ${plural(notSent, "link", "links")}`;
  else if (below && closesInDays !== null && closesInDays <= 7) needs = `closes in ${closesInDays} ${plural(closesInDays, "day", "days")}`;
  else if (!below && closesInDays === null && !demo) needs = "close it to release";

  if (!below) {
    return {
      ...base,
      now: true,
      needs,
      headline: `${counts.n} answers`,
      line: closesInDays === null ? "enough for a report · close it to release" : `enough for a report · closes in ${closesInDays} ${plural(closesInDays, "day", "days")}`,
    };
  }
  let tail: string;
  if (notSent !== null && notSent > 0) tail = `${notSent} ${plural(notSent, "link", "links")} not sent`;
  else if (closesInDays !== null) tail = `closes in ${closesInDays} ${plural(closesInDays, "day", "days")}`;
  else tail = "no close date";
  return { ...base, now: true, needs, headline: `${counts.n} of ${counts.floor}`, line: `answers needed · ${tail}` };
}

// ------------------------------------------------------------------------------------------------ tile 5

export type Released = { survey: ReportSurvey; closesAt: string | null; stats: ReportStats };

export type CultureView =
  | { kind: "none"; floor: number | null }
  | { kind: "one"; latest: Released; earlierNotReleased: number | null }
  | { kind: "compare"; latest: Released; comparison: WaveComparison; changed: DimensionChange[] };

/** Changed dimensions, the largest |difference| ÷ SE first. */
function changedFirst(c: WaveComparison): DimensionChange[] {
  return c.changes
    .filter((x) => x.label !== "within noise")
    .sort((a, b) => Math.abs(b.difference) / (b.se || 1) - Math.abs(a.difference) / (a.se || 1));
}

export function cultureView(input: {
  latest: Released | null;
  previous: Released | null;
  /** The wave below the latest when it exists but isn't released (too few answers), else null. */
  earlierNotReleased: number | null;
  /** The floor a result would need now (the open survey's, or the latest closed one's), when known. */
  floor: number | null;
}): CultureView {
  if (!input.latest) return { kind: "none", floor: input.floor };
  if (!input.previous) return { kind: "one", latest: input.latest, earlierNotReleased: input.earlierNotReleased };
  const comparison = compareWaves(
    { survey: input.previous.survey, stats: input.previous.stats },
    { survey: input.latest.survey, stats: input.latest.stats },
  );
  return { kind: "compare", latest: input.latest, comparison, changed: changedFirst(comparison) };
}

const mean2 = (x: number) => x.toFixed(2);

export function tile5(view: CultureView, now: Date): TileModel {
  const base = { id: 5 as const, needs: null, label: null };
  if (view.kind === "none") {
    return {
      ...base,
      now: false,
      headline: "No result yet",
      line: view.floor !== null ? `a result needs a closed scan with ${view.floor} answers` : "a result needs a closed scan",
    };
  }
  const closes = view.latest.closesAt;
  const isNow = closes !== null && (now.getTime() - Date.parse(closes)) / 86_400_000 <= PHASE_WINDOW_DAYS && Date.parse(closes) <= now.getTime();
  const wave = view.latest.survey.wave;
  if (view.kind === "one") {
    const eff = view.latest.stats.dimensions.efficacy.mean;
    return {
      ...base,
      now: isNow,
      headline: `Efficacy ${mean2(eff)}`,
      line:
        view.earlierNotReleased !== null
          ? `wave ${wave} · wave ${view.earlierNotReleased} had too few answers to compare`
          : `${wave === null ? "this scan" : `wave ${wave}`} · nothing to compare yet`,
    };
  }
  if (view.changed.length === 0) {
    const a = view.comparison.earlier.survey.wave;
    return { ...base, now: isNow, headline: "No clear change", line: `all four within noise, wave ${a} → ${wave}` };
  }
  const top = view.changed[0];
  const more = view.changed.length - 1;
  return {
    ...base,
    now: isNow,
    headline: `${DIMENSION_LABEL[top.dimension as Dimension]} ${top.label}${more > 0 ? ` +${more} more` : ""}`,
    line: `${mean2(top.earlier)} → ${mean2(top.later)}${more === 0 ? " · the rest within noise" : ""}`,
  };
}

// ------------------------------------------------------------------------------------------------ the page

/**
 * Which tile opens with no `?tile`: a Now tile that also Needs you (cycle tiles before tile 4); else the Now cycle
 * tile; else tile 4 if Now, else tile 5 if Now; else tile 1.
 */
export function pickOpenTile(tiles: readonly TileModel[]): TileId {
  const byId = (id: TileId) => tiles.find((t) => t.id === id);
  for (const id of [1, 2, 3, 4, 5] as TileId[]) {
    const t = byId(id);
    if (t?.now && t.needs) return id;
  }
  for (const id of [1, 2, 3] as TileId[]) if (byId(id)?.now) return id;
  if (byId(4)?.now) return 4;
  if (byId(5)?.now) return 5;
  return 1;
}

/** `?tile=` as a tile, or null. */
export function parseTile(param: string | string[] | undefined): TileId | null {
  return typeof param === "string" && /^[1-5]$/.test(param) ? (Number(param) as TileId) : null;
}

export type { HiddenReason };
