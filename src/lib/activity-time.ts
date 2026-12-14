/**
 * The time of a record's visit and debrief (requirements H1, H5; task 42, script 043): what the log form may
 * write, and the minutes each person is credited.
 *
 * Each part (the visit, the debrief) is a date and a start and end clock time, with no time zone. A part is all
 * set or all empty; it ends after it starts and lasts at most 4 hours; a debrief is not dated before its visit
 * (dates only). These are the same checks as scripts/043_activity_times.sql's CHECKs: keep them in step.
 *
 * Minutes per person (H5): the visitor gets the visit and the debrief, the host the debrief only (the lesson is
 * their normal teaching). No rounding: a sponsor applies its own. Hours are shown to one decimal, rounded the way
 * Postgres's round(numeric, 1) does for the lead's totals.
 *
 * Pure helpers only (the one import is pure too), so `npm test` can load it directly.
 */

import { isDate } from "./cycles.ts";

export type ActivityTimes = {
  visit_date: string | null;
  visit_start: string | null;
  visit_end: string | null;
  debrief_date: string | null;
  debrief_start: string | null;
  debrief_end: string | null;
};

export const NO_TIMES: ActivityTimes = {
  visit_date: null,
  visit_start: null,
  visit_end: null,
  debrief_date: null,
  debrief_start: null,
  debrief_end: null,
};

export type ActivityPart = "visit" | "debrief";

/** The longest a part may last, in minutes (043: `<= interval '4 hours'`). */
export const MAX_PART_MINUTES = 240;

export function partIncomplete(part: ActivityPart): string {
  return `Give the ${part}'s date, start and end, or leave all three empty.`;
}
export function partNotForward(part: ActivityPart): string {
  return `The ${part} has to end after it starts.`;
}
export function partTooLong(part: ActivityPart): string {
  return `A ${part} can be at most 4 hours.`;
}
export function partBadDate(part: ActivityPart): string {
  return `The ${part}'s date isn't a real date.`;
}
export function partBadTime(part: ActivityPart): string {
  return `The ${part}'s times aren't clock times.`;
}
export const DEBRIEF_BEFORE_VISIT = "The debrief can't be before the visit.";

const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;

/** Minutes after midnight of an `HH:MM` or `HH:MM:SS` clock time (as a time input sends and Postgres returns), or null. */
export function clockMinutes(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const m = CLOCK.exec(value.trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]) + (m[3] ? Number(m[3]) / 60 : 0);
}

/** A part's length in minutes, or null when either end is missing or not a clock time. */
export function partMinutes(start: unknown, end: unknown): number | null {
  const s = clockMinutes(start);
  const e = clockMinutes(end);
  return s === null || e === null ? null : e - s;
}

type PartValue = { date: string; start: string; end: string } | null;

/**
 * One part from the form's three values: null when all three are empty, else the checked values (a clock time
 * kept as `HH:MM`), else the message the form shows.
 */
export function partFromForm(
  part: ActivityPart,
  date: unknown,
  start: unknown,
  end: unknown
): { ok: true; value: PartValue } | { ok: false; error: string } {
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const [d, s, e] = [str(date), str(start), str(end)];
  if (!d && !s && !e) return { ok: true, value: null };
  if (!d || !s || !e) return { ok: false, error: partIncomplete(part) };
  if (!isDate(d)) return { ok: false, error: partBadDate(part) };
  const minutes = partMinutes(s, e);
  if (minutes === null) return { ok: false, error: partBadTime(part) };
  if (minutes <= 0) return { ok: false, error: partNotForward(part) };
  if (minutes > MAX_PART_MINUTES) return { ok: false, error: partTooLong(part) };
  return { ok: true, value: { date: d, start: s.slice(0, 5), end: e.slice(0, 5) } };
}

/** The six form fields (`visit_date`, `visit_start`, ... `debrief_end`), checked. Nothing given is NO_TIMES. */
export function activityTimesFromForm(
  form: { get(name: string): unknown }
): { ok: true; times: ActivityTimes } | { ok: false; error: string } {
  const visit = partFromForm("visit", form.get("visit_date"), form.get("visit_start"), form.get("visit_end"));
  if (!visit.ok) return visit;
  const debrief = partFromForm("debrief", form.get("debrief_date"), form.get("debrief_start"), form.get("debrief_end"));
  if (!debrief.ok) return debrief;
  // YYYY-MM-DD strings compare as dates.
  if (visit.value && debrief.value && debrief.value.date < visit.value.date) {
    return { ok: false, error: DEBRIEF_BEFORE_VISIT };
  }
  return {
    ok: true,
    times: {
      visit_date: visit.value?.date ?? null,
      visit_start: visit.value?.start ?? null,
      visit_end: visit.value?.end ?? null,
      debrief_date: debrief.value?.date ?? null,
      debrief_start: debrief.value?.start ?? null,
      debrief_end: debrief.value?.end ?? null,
    },
  };
}

/** Whether a stored row (or none) has a visit or a debrief. A row with every field null means "no times". */
export function hasTimes(times: Partial<ActivityTimes> | null | undefined): boolean {
  return Boolean(times && (times.visit_date || times.debrief_date));
}

/**
 * The minutes a person is credited for one record (H5): the visitor the visit and the debrief, the host the
 * debrief only. Null when the record has no times (shown as no minutes, not 0).
 */
export function creditedMinutes(
  times: Partial<ActivityTimes> | null | undefined,
  role: "host" | "visitor"
): number | null {
  if (!times || !hasTimes(times)) return null;
  const visit = times.visit_date ? partMinutes(times.visit_start, times.visit_end) ?? 0 : 0;
  const debrief = times.debrief_date ? partMinutes(times.debrief_start, times.debrief_end) ?? 0 : 0;
  return role === "visitor" ? visit + debrief : debrief;
}

/** Minutes as hours to one decimal, rounding half up (as Postgres's round(numeric, 1) does for positive values). */
export function hoursFromMinutes(minutes: number): number {
  return Math.round((minutes / 60) * 10 + 1e-9) / 10;
}

/** "1.3" for 75 minutes; "0" for none. */
export function formatHours(minutes: number): string {
  const h = hoursFromMinutes(minutes);
  return Number.isInteger(h) ? String(h) : h.toFixed(1);
}

/** "9:35 AM" for "09:35" or "09:35:00"; "" for anything else. */
export function formatClock(value: unknown): string {
  const minutes = clockMinutes(value);
  if (minutes === null) return "";
  const h = Math.floor(minutes / 60);
  const m = Math.floor(minutes % 60);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** A clock time for a time input's value: "09:35" from "09:35:00"; "" when there is none. */
export function clockInputValue(value: unknown): string {
  return clockMinutes(value) === null ? "" : String(value).trim().slice(0, 5);
}

/** A stored row (any shape the API returns) as ActivityTimes, or null when it isn't one. */
export function timesOf(value: unknown): ActivityTimes | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const s = (k: keyof ActivityTimes) => (typeof row[k] === "string" ? (row[k] as string) : null);
  return {
    visit_date: s("visit_date"),
    visit_start: s("visit_start"),
    visit_end: s("visit_end"),
    debrief_date: s("debrief_date"),
    debrief_start: s("debrief_start"),
    debrief_end: s("debrief_end"),
  };
}
