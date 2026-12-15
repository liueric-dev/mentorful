/**
 * The leadership page's pure pieces (tasks 47 and 50): department mixing (Plan), the pace (This cycle; visit_pace(),
 * 048: steps of 5, D10), each cycle's figures (completion_totals, professional_learning_totals,
 * strategic_alignment), the strengths (school_themes), the Culture Scan window and the latest wave against the one
 * before. The tabs themselves (which opens, status lines, shares, month rows, tags) are in lead-tabs.ts. Pure, so
 * `npm test` covers them. Hidden values read as the database names them ("fewer than 5", "all but fewer than 5").
 */

import { PHASE_WINDOW_DAYS, daysBetween } from "./cycle-phase.ts";
import { showCycleDate } from "./cycles.ts";
import type { HiddenReason } from "./admin-metrics.ts";
import { compareWaves, type DimensionChange, type WaveComparison } from "./report/compare.ts";
import { DIMENSION_LABEL, type Dimension, type ReportStats } from "./report/stats.ts";
import type { ReportSurvey } from "./report/load.ts";
import type { SchoolThemes } from "./school-themes.ts";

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

/** "Dec 20" for a `YYYY-MM-DD`. */
export function shortDate(value: string | null): string | null {
  const full = showCycleDate(value);
  return full ? full.replace(/, \d{4}$/, "") : null;
}

// ------------------------------------------------------------------------------------------------ department mixing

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

// ------------------------------------------------------------------------------------------------ the pace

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

// ------------------------------------------------------------------------------------------------ function results and strengths

export type RpcResult = { data: unknown } | Unavailable;

const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

export type StrengthsView =
  | { kind: "none"; text: string }
  | { kind: "few" }
  | { kind: "strengths"; shown: { tag: string; count: number }[]; otherLine: string | null };

/** "What teachers noticed in each other": the shown strengths, then "The other ten strengths: fewer than 5 records each". */
export function strengthsView(themes: SchoolThemes | Unavailable | null): StrengthsView {
  if (themes === null) return { kind: "none", text: NOT_AVAILABLE };
  if ("unavailable" in themes) return { kind: "none", text: unavailableText(themes) };
  if (themes.submitted === null) return { kind: "few" };
  const shown = themes.strengths.filter((s): s is { tag: string; count: number } => s.count !== null);
  const rest = themes.strengths.length - shown.length;
  return {
    kind: "strengths",
    shown,
    otherLine: rest > 0 ? `The other ${numberWord(rest)} strengths: fewer than 5 records each.` : null,
  };
}

// ------------------------------------------------------------------------------------------------ the Culture Scan window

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

// ------------------------------------------------------------------------------------------------ the latest result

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

/** The latest result's headline (tile 5 of task 47): what changed, and whether it was released in the last 42 days. */
export type ScanHeadline = { headline: string; line: string | null; now: boolean };

export function tile5(view: CultureView, now: Date): ScanHeadline {
  const base = {};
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

export type { HiddenReason };
