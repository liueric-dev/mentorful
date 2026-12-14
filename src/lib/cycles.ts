/**
 * Creating a cycle (requirement C1): the length presets and the form's checks.
 *
 * Dates are the `YYYY-MM-DD` strings a date input gives and `cycles.starts_at` /
 * `ends_at` store (Postgres `date`). Arithmetic is done in UTC so a daylight
 * saving change can never move a date by one.
 *
 * Pure data and helpers only: no imports, so `npm test` can load it directly.
 */

export const CYCLE_LENGTHS = {
  quarter: { label: "Quarter (9 weeks)", weeks: 9 },
  semester: { label: "Semester (18 weeks)", weeks: 18 },
} as const;

export type CycleLength = keyof typeof CYCLE_LENGTHS;

export const DEFAULT_CYCLE_LENGTH: CycleLength = "quarter";

/** The schema's words (cycles_status_check). The spec's "closed" is `complete`. */
export const CYCLE_STATUSES = ["upcoming", "active", "complete"] as const;

export type CycleStatus = (typeof CYCLE_STATUSES)[number];

export const DEFAULT_CYCLE_STATUS: CycleStatus = "upcoming";

export function isCycleLength(value: unknown): value is CycleLength {
  return value === "quarter" || value === "semester";
}

/** Parses a strict `YYYY-MM-DD` that names a real day (no 2026-02-30), as UTC midnight. */
function parseDate(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return date;
}

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function isDate(value: string): boolean {
  return parseDate(value) !== null;
}

/**
 * The end date a length preset fills in: the last day of the last week, so a
 * cycle of N weeks runs N × 7 days including its start day (start + 7N − 1).
 * A quarter starting Monday 2026-01-05 ends Sunday 2026-03-08.
 *
 * Returns "" when the start date isn't a valid date, so the form leaves the end
 * date blank rather than inventing one.
 */
export function endDateForLength(start: string, length: CycleLength): string {
  const date = parseDate(start);
  if (!date) return "";
  date.setUTCDate(date.getUTCDate() + CYCLE_LENGTHS[length].weeks * 7 - 1);
  return formatDate(date);
}

export type CycleInput = {
  name: string;
  starts_at: string;
  ends_at: string;
  strategic_priority: string | null;
  status: CycleStatus;
};

export type CycleValidation = { ok: true; value: CycleInput } | { ok: false; error: string };

/**
 * Checks the create-cycle form. The messages are shown to the school lead as
 * they are. The database's policy is still the check on who may create one.
 */
export function validateCycle(fields: {
  name?: unknown;
  starts_at?: unknown;
  ends_at?: unknown;
  strategic_priority?: unknown;
  status?: unknown;
}): CycleValidation {
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

  const name = str(fields.name);
  if (!name) return { ok: false, error: "Give the cycle a name." };

  const start = str(fields.starts_at);
  if (!start) return { ok: false, error: "Choose a start date." };
  if (!isDate(start)) return { ok: false, error: "The start date isn't a real date." };

  const end = str(fields.ends_at);
  if (!end) return { ok: false, error: "Choose an end date." };
  if (!isDate(end)) return { ok: false, error: "The end date isn't a real date." };

  // Both are YYYY-MM-DD, so comparing the strings compares the dates.
  if (end <= start) return { ok: false, error: "The end date has to be after the start date." };

  const rawStatus = str(fields.status) || DEFAULT_CYCLE_STATUS;
  if (!(CYCLE_STATUSES as readonly string[]).includes(rawStatus)) {
    return { ok: false, error: "Choose upcoming, active or complete for the status." };
  }

  const priority = str(fields.strategic_priority);

  return {
    ok: true,
    value: {
      name,
      starts_at: start,
      ends_at: end,
      strategic_priority: priority || null,
      status: rawStatus as CycleStatus,
    },
  };
}
