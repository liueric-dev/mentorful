/**
 * Which moment of the year a school is in, from its cycles' dates (requirements C13, D9; task 47). Pure, so
 * `npm test` covers every rule. Since task 50 (D12) the tiles are tabs: tile 1 is Plan, tiles 2 and 3 This cycle
 * (lead-tabs.ts's openTab), so `nowTile` 2 or 3 opens This cycle.
 *
 * A cycle's phase comes from its dates, not its status, which goes stale (leads can't edit it):
 *  - no cycles: tile 1 ("who should work with whom?") is Now;
 *  - a cycle running (starts_at <= today <= ends_at, status not `complete`): tile 2 ("are we on pace?") is Now;
 *  - otherwise a cycle that ended in the last 42 days: tile 3 ("what do I tell staff?") is Now;
 *  - otherwise tile 1 is Now (planning; `next` names a cycle that starts later, if any).
 * A cycle missing a date falls back to its status: `active` runs; `complete` has ended (Now for tile 3 within 42
 * days of its end date, which it may not have); `upcoming` is planning.
 *
 * "Ended" is `cycleHasEnded` (src/lib/cycles.ts, shared with the teacher's dashboard). A `complete` cycle whose
 * dates still contain today is neither running nor (by date) ended; it is treated as ended today.
 *
 * Dates are `YYYY-MM-DD` strings (cycles.starts_at / ends_at are Postgres dates); `today` is one too. For the demo
 * school `leadToday` gives DEMO_TODAY (M8), so the demo reads as two days after Fall 2025 ended.
 */

import { cycleHasEnded } from "./cycles.ts";
import { DEMO_SCHOOL_ID, DEMO_TODAY } from "./demo.ts";

/** How long after a cycle's end tile 3 stays Now (and, for a released wave, tile 5). */
export const PHASE_WINDOW_DAYS = 42;

export type PhaseCycle = {
  id: string;
  name: string;
  status: string | null;
  starts_at: string | null;
  ends_at: string | null;
};

export type CycleTile = 1 | 2 | 3;

export type CyclePhase<T extends PhaseCycle> = {
  /** The cycle tile marked Now. */
  nowTile: CycleTile;
  /** The cycle running today (the latest-ending one if several), or null. */
  running: T | null;
  /** Cycles that have ended, latest end first (tile 3 shows the first three). */
  ended: T[];
  /** The first of `ended`, or null. */
  latestEnded: T | null;
  /** The next cycle to start after today (earliest start), or null. */
  next: T | null;
  /** The cycle tile 2 reports on: the running cycle, else the latest ended one, else null. */
  paceCycle: T | null;
  /** The cycle whose pairs the lead plans from (/admin/pairings): running, else next, else the latest ended. */
  pairsCycle: T | null;
};

/** The lead's "today": DEMO_TODAY for the demo school (M8), else the UTC date. */
export function leadToday(schoolId: string | null | undefined, now: Date): string {
  return schoolId === DEMO_SCHOOL_ID ? DEMO_TODAY : now.toISOString().slice(0, 10);
}

/** Whole days from `a` to `b` (both `YYYY-MM-DD`), UTC. */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** Whether a cycle runs today: by its dates when it has both, else by status `active`. Never a `complete` one. */
export function isRunning(c: PhaseCycle, today: string): boolean {
  if (c.status === "complete") return false;
  if (c.starts_at && c.ends_at) return c.starts_at <= today && today <= c.ends_at;
  if (c.starts_at && !c.ends_at) return c.status === "active" && c.starts_at <= today;
  if (!c.starts_at && c.ends_at) return c.status === "active" && today <= c.ends_at;
  return c.status === "active";
}

/** Whether a cycle has ended by today: C13's rule, and a `complete` cycle counts as ended whatever its dates. */
export function hasEnded(c: PhaseCycle, today: string): boolean {
  return cycleHasEnded(c, today) || c.status === "complete";
}

/** The date a cycle ended, for ordering and the 42-day window: its end date, capped at today; null if unknown. */
function endedOn(c: PhaseCycle, today: string): string | null {
  if (!c.ends_at) return null;
  return c.ends_at < today ? c.ends_at : today;
}

const laterFirst = (a: string | null, b: string | null) =>
  a === b ? 0 : a === null ? 1 : b === null ? -1 : a < b ? 1 : -1;

export function cyclePhase<T extends PhaseCycle>(cycles: readonly T[], today: string): CyclePhase<T> {
  const byId = (a: T, b: T) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

  const running =
    cycles
      .filter((c) => isRunning(c, today))
      .sort((a, b) => laterFirst(a.ends_at, b.ends_at) || laterFirst(a.starts_at, b.starts_at) || byId(a, b))[0] ??
    null;

  const ended = cycles
    .filter((c) => c !== running && hasEnded(c, today))
    .sort(
      (a, b) =>
        laterFirst(endedOn(a, today), endedOn(b, today)) || laterFirst(a.starts_at, b.starts_at) || byId(a, b),
    );
  const latestEnded = ended[0] ?? null;

  const next =
    cycles
      .filter((c) => c !== running && !hasEnded(c, today) && c.starts_at !== null && c.starts_at > today)
      .sort((a, b) => -laterFirst(a.starts_at, b.starts_at) || byId(a, b))[0] ?? null;

  let nowTile: CycleTile = 1;
  if (running) nowTile = 2;
  else if (latestEnded) {
    const on = endedOn(latestEnded, today);
    if (on !== null && daysBetween(on, today) <= PHASE_WINDOW_DAYS) nowTile = 3;
  }

  return {
    nowTile,
    running,
    ended,
    latestEnded,
    next,
    paceCycle: running ?? latestEnded,
    pairsCycle: running ?? next ?? latestEnded,
  };
}
