/**
 * The leadership page as four tabs (task 50; D12, D13, D14, D15): which tab opens, each tab's status line, the four
 * shares of a cycle, the district line, the pace's month rows and week cells, the department grid's labels and
 * shades, the never-paired groups, the Plan's counts and the pairing suggestions' tags. Pure, so `npm test` covers
 * them; the pieces kept from task 47 (mixing, the pace's steps, the scan window, the wave comparison) are in
 * lead-tiles.ts. Hidden values read as the database names them ("fewer than 5", "all but fewer than 5"); a percent
 * is never worked out from a hidden count, and never from a zero denominator.
 */

import { PHASE_WINDOW_DAYS, daysBetween, type CyclePhase, type PhaseCycle } from "./cycle-phase.ts";
import { HIDDEN_LABEL } from "./admin-metrics.ts";
import { evenPace, mondayOf, type Mixing, type MixTeacher, type Pace, type RpcResult, type Unavailable } from "./lead-tiles.ts";
import { DIMENSIONS, DIMENSION_LABEL, type Dimension } from "./report/stats.ts";

// ------------------------------------------------------------------------------------------------ tabs

export const TAB_IDS = ["plan", "cycle", "scan", "approvals"] as const;
export type TabId = (typeof TAB_IDS)[number];

export const TAB_NAME: Record<TabId, string> = {
  plan: "Plan",
  cycle: "This cycle",
  scan: "Culture Scan",
  approvals: "Approvals",
};

const one = (v: string | string[] | undefined | null) => (Array.isArray(v) ? v[0] : v);

/**
 * The tab the page opens on: `?tab=` when it names one; else an old `?tile=` (1 Plan, 2 and 3 This cycle, 4 and 5
 * Culture Scan); else This cycle while a cycle runs or ended in the last 42 days (cyclePhase's tile 2 or 3), else
 * Plan. Approvals and Culture Scan never open by themselves.
 */
export function openTab(
  tab: string | string[] | undefined | null,
  tile: string | string[] | undefined | null,
  phase: Pick<CyclePhase<PhaseCycle>, "nowTile">,
): TabId {
  const t = one(tab);
  if (t && (TAB_IDS as readonly string[]).includes(t)) return t as TabId;
  const n = one(tile);
  if (n === "1") return "plan";
  if (n === "2" || n === "3") return "cycle";
  if (n === "4" || n === "5") return "scan";
  return phase.nowTile === 1 ? "plan" : "cycle";
}

// ------------------------------------------------------------------------------------------------ words and dates

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const NBSP = " ";

/** A `YYYY-MM-DD`, or the UTC day of a timestamp; null for anything else. */
export function dayOf(value: string | null | undefined): string | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const t = Date.parse(value);
  return Number.isNaN(t) ? null : new Date(t).toISOString().slice(0, 10);
}

/**
 * "Dec 20" (a non-breaking space between month and day); "Jan 8, 2025" when more than a year from `today`. The
 * demo's surveys carry 2026 dates while its cycles are in 2025 (M8): without the year "closed Nov 20" doesn't read
 * as the future.
 */
export function leadDate(value: string | null | undefined, today: string): string {
  const d = dayOf(value);
  if (!d) return "";
  const text = `${MONTH_SHORT[Number(d.slice(5, 7)) - 1]}${NBSP}${Number(d.slice(8, 10))}`;
  return Math.abs(daysBetween(d, today)) > 365 ? `${text}, ${d.slice(0, 4)}` : text;
}

/** "SEP ’24" from a cycle's start date; its name with none. */
export function cycleLabel(c: { name: string; starts_at: string | null }): string {
  const d = dayOf(c.starts_at);
  if (!d) return c.name;
  return `${MONTH_SHORT[Number(d.slice(5, 7)) - 1].toUpperCase()} ’${d.slice(2, 4)}`;
}

// ------------------------------------------------------------------------------------------------ cycle weeks

/** Week *w* of *W* of a running cycle on `today` (both 1-based; null without both dates). */
export function cycleWeek(c: PhaseCycle, today: string): { week: number; of: number } | null {
  if (!c.starts_at || !c.ends_at) return null;
  const of = Math.max(1, Math.ceil((daysBetween(c.starts_at, c.ends_at) + 1) / 7));
  const week = Math.min(of, Math.max(1, Math.floor(daysBetween(c.starts_at, today) / 7) + 1));
  return { week, of };
}

// ------------------------------------------------------------------------------------------------ status lines

export function planStatus(next: { name: string; starts_at: string | null } | null, paired: number, teachers: number, today: string): string {
  if (!next) return "Next cycle not set up yet";
  const starts = leadDate(next.starts_at, today);
  return `${next.name}${starts ? ` starts ${starts}` : ""} · ${paired} of ${teachers} paired`;
}

/** This cycle's line, for the cycle the panel shows: running, else the latest ended; null: none. */
export function cycleStatus(cycle: PhaseCycle | null, running: boolean, today: string): string {
  if (!cycle) return "No cycle yet";
  if (running) {
    const w = cycleWeek(cycle, today);
    return w ? `${cycle.name} · week ${w.week} of ${w.of}` : `${cycle.name} · running`;
  }
  const ended = leadDate(cycle.ends_at, today);
  return ended ? `${cycle.name} · ended ${ended}` : `${cycle.name} · ended`;
}

const waveName = (wave: number | null) => (wave === null ? "Culture Scan" : `Wave ${wave}`);

export type ScanStatusInput = {
  /** The open wave: its number, the links not sent yet (null: unknown) and its counts (null: unavailable). */
  open: { wave: number | null; notSent: number | null; n: number | null; floor: number | null } | null;
  /** The latest released wave, when it was released in the last 42 days (by the real clock), with its headline. */
  recent: { wave: number | null; headline: string } | null;
  /** The latest closed wave, released or not. */
  lastClosed: { wave: number | null; closes_at: string | null } | null;
};

export function scanStatus(input: ScanStatusInput, today: string): string {
  const o = input.open;
  if (o) {
    if (o.notSent !== null && o.notSent > 0) return `${waveName(o.wave)} open · ${plural(o.notSent, "link", "links")} to send`;
    if (o.n !== null && o.floor !== null) return `${waveName(o.wave)} open · ${o.n} of ${o.floor} answered`;
    return `${waveName(o.wave)} open`;
  }
  if (input.recent) return `${waveName(input.recent.wave)} · ${input.recent.headline}`;
  if (input.lastClosed) {
    const d = leadDate(input.lastClosed.closes_at, today);
    return `${waveName(input.lastClosed.wave)} · ${d ? `closed ${d}` : "closed"}`;
  }
  return "No Culture Scan yet";
}

/** Whether a wave closed in the last 42 days (the real clock): the Culture Scan line then gives its headline. */
export function releasedRecently(closesAt: string | null, now: Date): boolean {
  if (!closesAt) return false;
  const t = Date.parse(closesAt);
  if (Number.isNaN(t) || t > now.getTime()) return false;
  return (now.getTime() - t) / 86_400_000 <= PHASE_WINDOW_DAYS;
}

/** "2 pairing suggestions · PD hours from 2 teachers", or "Nothing waiting"; null credit: PD hours not on the site. */
export function approvalsStatus(suggestions: number, creditTeachers: number | null): string {
  const parts: string[] = [];
  if (suggestions > 0) parts.push(plural(suggestions, "pairing suggestion", "pairing suggestions"));
  if (creditTeachers) parts.push(`PD hours from ${plural(creditTeachers, "teacher", "teachers")}`);
  return parts.length ? parts.join(" · ") : "Nothing waiting";
}

// ------------------------------------------------------------------------------------------------ shares (D13)

export type Share =
  | { kind: "value"; n: number; of: number; pct: number }
  | { kind: "hidden"; text: string }
  /** Not available ("not set up on this site yet"), or no denominator ("—"). */
  | { kind: "none"; text: string };

const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
const NONE_DASH: Share = { kind: "none", text: "—" };

function share(n: number, of: number): Share {
  if (!(of > 0) || n > of) return NONE_DASH;
  return { kind: "value", n, of, pct: Math.round((n / of) * 100) };
}

function hiddenShare(reason: unknown): Share {
  return { kind: "hidden", text: reason === "most" ? HIDDEN_LABEL.most : reason === "secondary" ? HIDDEN_LABEL.secondary : HIDDEN_LABEL.few };
}

const NOT_SET_UP_TEXT = "not set up on this site yet";
const NOT_AVAILABLE_TEXT = "isn't available right now";

type Read = { ok: Record<string, unknown> } | { fail: Share };

function rpcObject(r: RpcResult | null): Read {
  if (r === null) return { fail: { kind: "none", text: NOT_AVAILABLE_TEXT } };
  if ("unavailable" in r) {
    return { fail: { kind: "none", text: r.unavailable === "not-set-up" ? NOT_SET_UP_TEXT : NOT_AVAILABLE_TEXT } };
  }
  const d = r.data;
  return d && typeof d === "object" && !Array.isArray(d)
    ? { ok: d as Record<string, unknown> }
    : { fail: { kind: "none", text: NOT_AVAILABLE_TEXT } };
}

/** Teachers who took part: completion_totals().taking_part ÷ teachers (the frozen count once 052 is on, D13). */
export function tookPartShare(completion: RpcResult | null): Share {
  const r = rpcObject(completion);
  if ("fail" in r) return r.fail;
  const c = r.ok;
  if (!("taking_part" in c)) return { kind: "none", text: NOT_SET_UP_TEXT };
  if (c.taking_part === null) return hiddenShare(((c.hidden ?? {}) as Record<string, unknown>).taking_part);
  if (!isInt(c.taking_part) || !isInt(c.teachers)) return { kind: "none", text: NOT_AVAILABLE_TEXT };
  return share(c.taking_part, c.teachers);
}

/** Pairs that logged their visit: visit_pace().visits ÷ pairs (only a submitted record counts). */
export function loggedShare(pace: Pace | Unavailable | null): Share {
  if (pace === null) return { kind: "none", text: NOT_AVAILABLE_TEXT };
  if ("unavailable" in pace) return { kind: "none", text: pace.unavailable === "not-set-up" ? NOT_SET_UP_TEXT : NOT_AVAILABLE_TEXT };
  return share(pace.visits, pace.pairs);
}

/** Pairs from different departments, from the mixing data (names and pairs are not private: the map shows them). */
export function crossShare(mix: Mixing | null, cycleId: string): Share {
  if (!mix) return { kind: "none", text: NOT_AVAILABLE_TEXT };
  const c = mix.perCycle.find((x) => x.cycleId === cycleId);
  return c ? share(c.across, c.total) : NONE_DASH;
}

export type PriorityShare = { priority: string | null; share: Share };

/** Visits on the cycle's priority: strategic_alignment()'s aligned ÷ submitted (044's hiding). */
export function priorityShare(alignment: RpcResult | null, fallbackPriority: string | null): PriorityShare {
  const r = rpcObject(alignment);
  const fallback = fallbackPriority?.trim() || null;
  if ("fail" in r) return { priority: fallback, share: r.fail };
  const a = r.ok;
  const priority = typeof a.priority === "string" && a.priority.trim() ? a.priority.trim() : fallback;
  if (!priority) return { priority: null, share: { kind: "none", text: "No priority set" } };
  const hidden = (a.hidden ?? {}) as Record<string, unknown>;
  if (a.submitted === null) return { priority, share: hiddenShare("few") };
  if (a.aligned === null) return { priority, share: hiddenShare(hidden.aligned) };
  if (!isInt(a.aligned) || !isInt(a.submitted)) return { priority, share: { kind: "none", text: NOT_AVAILABLE_TEXT } };
  return { priority, share: share(a.aligned, a.submitted) };
}

/** The figure a card shows: "89%", or the hidden or missing text. */
export function shareText(s: Share): string {
  return s.kind === "value" ? `${s.pct}%` : s.text;
}

/** "51 of 57 teachers": a running cycle's figure, with no comparison. */
export function shareCount(s: Share, unit: [string, string]): string {
  if (s.kind !== "value") return s.text;
  return `${s.n} of ${s.of} ${s.of === 1 ? unit[0] : unit[1]}`;
}

/**
 * A share card's caption: "51 of 57 teachers · up from 70%". With no earlier cycle, "· first cycle: nothing to
 * compare yet"; with the earlier figure hidden or missing, no comparison. A hidden or missing figure is its text.
 */
export function shareCaption(current: Share, earlier: Share | undefined, unit: [string, string]): string {
  if (current.kind !== "value") return current.text;
  const base = shareCount(current, unit);
  if (earlier === undefined) return `${base} · first cycle: nothing to compare yet`;
  if (earlier.kind !== "value") return base;
  const word = current.pct > earlier.pct ? "up from" : current.pct < earlier.pct ? "down from" : "same as";
  return `${base} · ${word} ${earlier.pct}%`;
}

const norm = (s: string | null) => (s ?? "").trim().replace(/\s+/g, " ").toLowerCase();

/** The priority card's caption: "10 of 33 visits · a new priority". */
export function priorityCaption(current: PriorityShare, earlier: PriorityShare | undefined): string {
  if (current.share.kind !== "value") return current.share.text;
  const base = `${current.share.n} of ${current.share.of} ${current.share.of === 1 ? "visit" : "visits"}`;
  if (earlier && earlier.priority && current.priority && norm(earlier.priority) !== norm(current.priority)) {
    return `${base} · a new priority`;
  }
  return base;
}

export type ShareBar = { label: string; name: string; pct: number | null; text: string; current: boolean };

/** One bar per cycle (oldest first, the last one current): a percent, or none for a hidden or missing figure. */
export function shareBars(cycles: readonly { name: string; starts_at: string | null }[], shares: readonly Share[]): ShareBar[] {
  return cycles.map((c, i) => {
    const s = shares[i];
    return {
      label: cycleLabel(c),
      name: c.name,
      pct: s.kind === "value" ? s.pct : null,
      text: shareText(s),
      current: i === cycles.length - 1,
    };
  });
}

/** "SEP ’24 Fall 2024 · JAN ’25 Spring 2025 · SEP ’25 Fall 2025": the line under the cards. */
export function labelLine(cycles: readonly { name: string; starts_at: string | null }[]): string | null {
  const parts = cycles.filter((c) => cycleLabel(c) !== c.name).map((c) => `${cycleLabel(c)} ${c.name}`);
  return parts.length ? parts.join(" · ") : null;
}

/**
 * "For your district report: 33 visits, 51 teachers took part, 64.8 hours of peer learning (about 1.3 hours
 * each)." Hidden or unavailable parts are left out; null when every part is.
 */
export function districtLine(completion: RpcResult | null, learning: RpcResult | null): string | null {
  const okOf = (x: RpcResult | null) => {
    const r = rpcObject(x);
    return "ok" in r ? r.ok : {};
  };
  const c = okOf(completion);
  const l = okOf(learning);
  const visits = isInt(c.visits) ? c.visits : null;
  const took = isInt(c.taking_part) ? c.taking_part : null;
  const hours = typeof l.hours === "number" && Number.isFinite(l.hours) ? l.hours : null;
  const parts: string[] = [];
  if (visits !== null) parts.push(plural(visits, "visit", "visits"));
  if (took !== null) parts.push(`${plural(took, "teacher", "teachers")} took part`);
  if (hours !== null) {
    const each = took ? ` (about ${(hours / took).toFixed(1)} hours each)` : "";
    parts.push(`${hours.toFixed(1)} hours of peer learning${each}`);
  }
  return parts.length ? `${parts.join(", ")}.` : null;
}

// ------------------------------------------------------------------------------------------------ the pace (D10)

export type MonthRow = {
  /** "September", "Today Dec 22", "Dec 20 (end)". */
  label: string;
  kind: "month" | "today" | "end";
  /** The count shown: a month's level ("15+"), today's exact count, the end's count, or "—" before the end. */
  count: string;
  /** The even pace at that point, or the pairs at the end. */
  even: string;
  /** Bar fill and even-pace marker, 0-100 of the pairs; null: no bar. */
  fill: number | null;
  marker: number | null;
  /** The end row's tail: ", 1 short", ", every pair". */
  tail: string | null;
};

function lastDayOfMonth(y: number, m: number): string {
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

const pct = (n: number, of: number) => (of > 0 ? Math.min(100, Math.max(0, Math.round((n / of) * 100))) : 0);

/** A month's level: rounded down to a multiple of 5 already (D10); "15+", or "under 5". */
const levelText = (n: number) => (n > 0 ? `${n}+` : "under 5");

/**
 * The pace's rows: one per month that ended before the cycle did (and, while it runs, before today), its level the
 * last step whose week (its Monday) is on or before the month's last day, against the even pace at that day; then
 * while running a "Today" row with the exact count; then the end row ("—" until the cycle ends).
 */
export function monthRows(input: {
  pace: Pace;
  starts: string;
  ends: string;
  today: string;
  ended: boolean;
}): MonthRow[] {
  const { pace, starts, ends, today, ended } = input;
  const steps = [...pace.steps].sort((a, b) => (a.week < b.week ? -1 : a.week > b.week ? 1 : 0));
  const rows: MonthRow[] = [];
  let y = Number(starts.slice(0, 4));
  let m = Number(starts.slice(5, 7));
  for (;;) {
    const last = lastDayOfMonth(y, m);
    if (last >= ends || (!ended && last >= today)) break;
    let level = 0;
    for (const s of steps) if (s.week <= last) level = s.visits;
    const even = evenPace(pace.pairs, starts, ends, last) ?? 0;
    rows.push({
      label: MONTH_LONG[m - 1],
      kind: "month",
      count: levelText(level),
      even: String(even),
      fill: pct(level, pace.pairs),
      marker: pct(even, pace.pairs),
      tail: null,
    });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  if (!ended) {
    const even = evenPace(pace.pairs, starts, ends, today) ?? 0;
    rows.push({
      label: `Today ${leadDate(today, today)}`,
      kind: "today",
      count: String(pace.visits),
      even: String(even),
      fill: pct(pace.visits, pace.pairs),
      marker: pct(even, pace.pairs),
      tail: null,
    });
  }
  const short = pace.pairs - pace.visits;
  rows.push({
    label: `${leadDate(ends, today)} (end)`,
    kind: "end",
    count: ended ? String(pace.visits) : "—",
    even: String(pace.pairs),
    fill: ended ? pct(pace.visits, pace.pairs) : null,
    marker: 100,
    tail: ended ? (short > 0 ? `, ${short} short` : ", every pair") : null,
  });
  return rows;
}

export type WeekCell = { week: string; filled: boolean; future: boolean };
export type MonthSpan = { label: string; span: number };

/**
 * One cell per week from the Monday of the cycle's start to the Monday of its end: filled where the count reached
 * the next multiple of 5 (a visit_pace() step), "still to come" after today's week. Month labels span their weeks.
 */
export function weekCells(pace: Pace, starts: string, ends: string, today: string): { cells: WeekCell[]; months: MonthSpan[] } {
  const stepWeeks = new Set(pace.steps.map((s) => s.week));
  const first = mondayOf(starts);
  const last = mondayOf(ends);
  const todayWeek = mondayOf(today);
  const cells: WeekCell[] = [];
  const d = new Date(`${first}T00:00:00Z`);
  for (let w = first; w <= last; ) {
    cells.push({ week: w, filled: stepWeeks.has(w), future: w > todayWeek });
    d.setUTCDate(d.getUTCDate() + 7);
    w = d.toISOString().slice(0, 10);
  }
  const months: MonthSpan[] = [];
  for (const c of cells) {
    const label = MONTH_SHORT[Number(c.week.slice(5, 7)) - 1].toUpperCase();
    const prev = months[months.length - 1];
    if (prev && prev.label === label) prev.span += 1;
    else months.push({ label, span: 1 });
  }
  return { cells, months };
}

export type PaceText = {
  headline: number;
  unit: string;
  line: string;
  left: string | null;
  note: string;
};

const ROUNDING = "Monthly counts are rounded down to a multiple of 5 (5+ means 5 to 9), so no month points to one pair.";

/** The pace's right column (PaceText's picks; never "ahead", P10). */
export function paceText(input: {
  pace: Pace;
  cycle: { name: string; ends_at: string | null };
  today: string;
  ended: boolean;
  even: number | null;
}): PaceText {
  const { pace, cycle, today, ended, even } = input;
  const unit = `of ${pace.pairs}`;
  if (ended) {
    const short = pace.pairs - pace.visits;
    const end = leadDate(cycle.ends_at, today);
    const tail = short > 0 ? `, ${plural(short, "pair", "pairs")} short` : "; every pair logged their visit";
    return {
      headline: pace.visits,
      unit,
      line: `pairs logged their visit. ${cycle.name} ended${end ? ` ${end}` : ""}${tail}.`,
      left: null,
      note: `${ROUNDING} The total is exact.`,
    };
  }
  const behind = even === null ? 0 : Math.max(even - pace.visits, 0);
  const left = pace.pairs - pace.visits;
  const weeksLeft = cycle.ends_at ? Math.max(0, Math.ceil(daysBetween(today, cycle.ends_at) / 7)) : null;
  return {
    headline: pace.visits,
    unit,
    line: `pairs have logged their visit · ${behind > 0 ? `${behind} behind an even pace today` : "on an even pace"}`,
    left:
      left > 0
        ? `${plural(left, "pair", "pairs")} still to visit${weeksLeft !== null ? `, about ${plural(weeksLeft, "week", "weeks")} left` : ""}`
        : "Every pair has logged their visit.",
    note: `${ROUNDING} Today’s count is exact.`,
  };
}

// ------------------------------------------------------------------------------------------------ the department grid

/** A column's short name: one word gives its first four letters, several their initials; "/" ends the name. */
export function deptShort(name: string): string {
  const head = name.split("/")[0].trim();
  const words = head.split(/\s+/).filter(Boolean);
  if (words.length <= 1) return head.slice(0, 4).toUpperCase();
  return words.map((w) => w[0]).join("").toUpperCase();
}

/** A cell's shade, 1-6 (6 for six or more pairs); 0 for none. */
export function shade(pairs: number): number {
  return pairs <= 0 ? 0 : Math.min(pairs, 6);
}

const byName = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export type GridCell = { row: string; col: string; pairs: number; never: boolean; inside: boolean };
export type Grid = { departments: { name: string; short: string; teachers: number }[]; rows: GridCell[][] };

/** The lower-triangle grid: departments by name; a cell per pair of departments, the diagonal inside each. */
export function departmentGrid(mix: Mixing): Grid {
  const departments = [...mix.departments]
    .sort((a, b) => byName(a.name, b.name))
    .map((d) => ({ name: d.name, short: deptShort(d.name), teachers: d.teachers }));
  const edge = new Map(mix.edges.map((e) => [`${e.a}\u0000${e.b}`, e.pairs]));
  const rows = departments.map((r, i) =>
    departments.slice(0, i + 1).map((c, j) => {
      if (i === j) return { row: r.name, col: c.name, pairs: mix.inside[r.name] ?? 0, never: false, inside: true };
      const key = r.name < c.name ? `${r.name}\u0000${c.name}` : `${c.name}\u0000${r.name}`;
      const pairs = edge.get(key) ?? 0;
      return { row: r.name, col: c.name, pairs, never: pairs === 0, inside: false };
    }),
  );
  return { departments, rows };
}

/**
 * Each never-paired pair of departments once, under whichever has more never-paired partners (a tie goes to the
 * first by name); groups by how many they list, then by name.
 */
export function neverGroups(never: readonly [string, string][]): { department: string; partners: string[] }[] {
  const count = new Map<string, number>();
  for (const [a, b] of never) {
    count.set(a, (count.get(a) ?? 0) + 1);
    count.set(b, (count.get(b) ?? 0) + 1);
  }
  const groups = new Map<string, string[]>();
  for (const [x, y] of never) {
    const [a, b] = byName(x, y) <= 0 ? [x, y] : [y, x];
    const ca = count.get(a) ?? 0;
    const cb = count.get(b) ?? 0;
    const owner = cb > ca ? b : a;
    const other = owner === a ? b : a;
    groups.set(owner, [...(groups.get(owner) ?? []), other]);
  }
  return [...groups.entries()]
    .map(([department, partners]) => ({ department, partners: partners.sort(byName) }))
    .sort((a, b) => b.partners.length - a.partners.length || byName(a.department, b.department));
}

// ------------------------------------------------------------------------------------------------ Plan

export type Suggestion = {
  id: string;
  host_id: string;
  visitor_id: string;
  requested_by: string | null;
  cycle_id: string | null;
  created_at: string | null;
};

export type PlanNext = {
  paired: number;
  teachers: number;
  /** Distinct teachers who suggested a partner for the next cycle and aren't paired in it yet. */
  suggested: number;
  /** Teachers not in an approved pairing of the next cycle, by department then last name. */
  notPaired: MixTeacher[];
  /** Of those, never in any approved pairing. */
  neverPaired: number;
  /** Of the never-paired, those who have now suggested a partner. */
  neverSuggested: number;
  /** Counts by department, when more than 12 are not paired: "n of t". */
  byDepartment: { department: string; n: number; of: number }[] | null;
};

const deptOf = (t: MixTeacher) => t.department?.trim() || "No department";

/** The Plan's figures for the next cycle: approved pairs of it, suggestions for it (decision A), who's left. */
export function planNext(input: {
  teachers: readonly MixTeacher[];
  /** Approved pairings of the next cycle. */
  approved: readonly { host_id: string; visitor_id: string }[];
  /** Pending pairings of the next cycle. */
  pending: readonly Suggestion[];
  /** Teachers in no approved pairing of any cycle (mixing's `unpaired`). */
  everUnpaired: readonly MixTeacher[];
}): PlanNext {
  const ids = new Set(input.teachers.map((t) => t.id));
  const paired = new Set<string>();
  for (const p of input.approved) {
    if (ids.has(p.host_id)) paired.add(p.host_id);
    if (ids.has(p.visitor_id)) paired.add(p.visitor_id);
  }
  const requesters = new Set(
    input.pending.map((p) => p.requested_by).filter((id): id is string => !!id && ids.has(id) && !paired.has(id)),
  );
  const notPaired = input.teachers
    .filter((t) => !paired.has(t.id))
    .sort(
      (a, b) =>
        byName(deptOf(a), deptOf(b)) || byName(a.last_name ?? "", b.last_name ?? "") || byName(a.first_name ?? "", b.first_name ?? ""),
    );
  const never = new Set(input.everUnpaired.map((t) => t.id));
  const neverLeft = notPaired.filter((t) => never.has(t.id));
  let byDepartment: PlanNext["byDepartment"] = null;
  if (notPaired.length > 12) {
    const totals = new Map<string, { n: number; of: number }>();
    for (const t of input.teachers) {
      const d = deptOf(t);
      const x = totals.get(d) ?? { n: 0, of: 0 };
      x.of += 1;
      if (!paired.has(t.id)) x.n += 1;
      totals.set(d, x);
    }
    byDepartment = [...totals.entries()]
      .filter(([, x]) => x.n > 0)
      .map(([department, x]) => ({ department, ...x }))
      .sort((a, b) => byName(a.department, b.department));
  }
  return {
    paired: paired.size,
    teachers: input.teachers.length,
    suggested: requesters.size,
    notPaired,
    neverPaired: neverLeft.length,
    neverSuggested: neverLeft.filter((t) => requesters.has(t.id)).length,
    byDepartment,
  };
}

/** "By department. 4 of them have never been paired; 1 of those have now suggested a partner." (clauses at 0 left out) */
export function notPairedLine(neverPaired: number, neverSuggested: number, byDepartment: boolean): string | null {
  const parts: string[] = [];
  if (byDepartment) parts.push("By department.");
  if (neverPaired > 0) {
    const first = `${neverPaired} of them ${neverPaired === 1 ? "has" : "have"} never been paired`;
    parts.push(
      neverSuggested > 0
        ? `${first}; ${neverSuggested} of those ${neverSuggested === 1 ? "has" : "have"} now suggested a partner.`
        : `${first}.`,
    );
  }
  return parts.length ? parts.join(" ") : null;
}

// ------------------------------------------------------------------------------------------------ suggestions

export type SuggestionTag = { text: string; tone: "teal" | "grey" };

export type SuggestionPerson = { id: string; first_name: string | null; last_name: string | null; department: string | null };

/**
 * At most two tags on a pairing suggestion: a department tag ("Arts and History have never paired", teal, when the
 * grid's cell is empty; "Same department", grey), then "*First name*'s first cycle" (teal) for someone in no
 * approved pairing of any cycle, the requester when both are.
 */
export function suggestionTags(input: {
  requester: SuggestionPerson | null;
  other: SuggestionPerson | null;
  mix: Mixing | null;
}): SuggestionTag[] {
  const { requester, other, mix } = input;
  const tags: SuggestionTag[] = [];
  const a = requester?.department?.trim() || null;
  const b = other?.department?.trim() || null;
  if (a && b) {
    if (a === b) tags.push({ text: "Same department", tone: "grey" });
    else if (mix) {
      const [x, y] = byName(a, b) <= 0 ? [a, b] : [b, a];
      if (mix.never.some(([p, q]) => p === x && q === y)) tags.push({ text: `${x} and ${y} have never paired`, tone: "teal" });
    }
  }
  if (mix) {
    const never = new Set(mix.unpaired.map((t) => t.id));
    const first = [requester, other].find((p) => p && never.has(p.id));
    if (first) tags.push({ text: `${first.first_name?.trim() || "Their"}’s first cycle`, tone: "teal" });
  }
  return tags;
}

// ------------------------------------------------------------------------------------------------ Culture Scan

export const DIMENSION_GLOSS: Record<Dimension, string> = {
  structural: "who works with whom",
  relational: "trust",
  cognitive: "shared language",
  efficacy: "we can do this",
};

/** The table's rows, in instrument order: label, gloss. */
export const SCAN_ROWS = DIMENSIONS.map((d) => ({ dimension: d, label: DIMENSION_LABEL[d], gloss: DIMENSION_GLOSS[d] }));

/** "Up 0.51", "Down 0.12" or "within noise". */
export function changeText(label: "up" | "down" | "within noise", difference: number): string {
  if (label === "within noise") return "within noise";
  return `${label === "up" ? "Up" : "Down"} ${Math.abs(difference).toFixed(2)}`;
}

/** "0 people have answered · 36 needed for a report" ("1 person has answered"). */
export function answeredHeading(n: number, floor: number): string {
  return `${n} ${n === 1 ? "person has" : "people have"} answered · ${floor} needed for a report`;
}

/**
 * The open wave's lines under its bar (tile 4's states as text): answers stay hidden, the links not sent, and
 * when it matters, closing soon below the floor or enough to close and release.
 */
export function openWaveLines(input: {
  n: number | null;
  floor: number | null;
  notSent: number | null;
  closesInDays: number | null;
  demo: boolean;
}): string[] {
  const { n, floor, notSent, closesInDays, demo } = input;
  const lines: string[] = [
    `Answers stay hidden until the wave closes.${notSent ? ` ${plural(notSent, "link", "links")} not sent yet.` : ""}`,
  ];
  if (n !== null && floor !== null) {
    if (n >= floor) {
      lines.push(
        demo
          ? "Enough answers for a report. Surveys can’t be closed in the demo; a school lead closes them on the Culture Scan screen."
          : "Enough answers for a report. Close it on the Culture Scan screen to release it.",
      );
    } else if (closesInDays !== null && closesInDays <= 7) {
      lines.push(
        `It closes in ${plural(closesInDays, "day", "days")} and needs ${floor - n} more ${floor - n === 1 ? "answer" : "answers"} for a report.`,
      );
    }
  }
  return lines;
}

/** The latest closed wave's line when it had too few answers: "Wave 3 closed with 12 answers; it needed 36, so there is no report." */
export function belowFloorLine(wave: number | null, n: number, floor: number): string {
  return `${waveName(wave)} closed with ${plural(n, "answer", "answers")}; it needed ${floor}, so there is no report.`;
}
