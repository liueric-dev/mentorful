/**
 * Figures on the leadership dashboard (/admin) that come from the database's
 * aggregate functions, turned into what the page shows.
 *
 * Pure helpers only: no imports, so `npm test` can load it directly.
 */

export type Metric = { value: string; note: string };

/** A whole percent, e.g. 10 of 33 → "30%". */
export function wholePercent(part: number, total: number): string {
  return `${Math.round((part / total) * 100)}%`;
}

function count(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

/**
 * The "Aligned to priority" metric (requirements D3, D7) from
 * `strategic_alignment()` (script 028): `{submitted, aligned, priority}`, with
 * both counts null under 5 submitted records (P1) and `aligned` null when the
 * cycle has no priority.
 *
 * Pass `failed` when the call errored (for example a cold schema cache, or the
 * script not applied yet): the metric then shows "n/a", never a made-up number.
 * `result` undefined means there is no cycle to ask about.
 */
export function alignmentMetric(result: unknown, failed: boolean): Metric {
  if (failed) return { value: "n/a", note: "not available" };
  if (result === undefined) return { value: "n/a", note: "no cycle" };
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    return { value: "n/a", note: "not available" };
  }
  const r = result as Record<string, unknown>;
  const priority = typeof r.priority === "string" && r.priority.trim() ? r.priority.trim() : null;
  if (!priority) return { value: "n/a", note: "no priority set" };

  const submitted = count(r.submitted);
  const aligned = count(r.aligned);
  if (r.submitted === null) return { value: "n/a", note: "fewer than 5 records" };
  if (submitted === null || submitted === 0 || aligned === null || aligned > submitted) {
    return { value: "n/a", note: "not available" };
  }
  return {
    value: wholePercent(aligned, submitted),
    note: `${aligned} of ${submitted} records tagged ${priority}`,
  };
}

/** What a hidden count (P1: under 5, zero included) reads as on the page. */
export const HIDDEN_COUNT = "fewer than 5";

/**
 * A participation cell (requirement D1): `count` as a whole percent of
 * `teachers`. A null count was hidden by the database (P1) and reads
 * "fewer than 5"; it is never turned into a number.
 */
export function participationPercent(count: number | null, teachers: number): string {
  if (count === null) return HIDDEN_COUNT;
  if (!(teachers > 0)) return "n/a";
  return wholePercent(count, teachers);
}

export type CompletionCounts = {
  teachers: number;
  hosted: number | null;
  visited: number | null;
  debrief: number | null;
  complete: number | null;
};

export type CompletionTotals = CompletionCounts & {
  visits: number;
  departments: (CompletionCounts & { department: string })[];
};

function hidden(value: unknown): number | null | undefined {
  if (value === null) return null;
  return count(value) ?? undefined;
}

function counts(raw: unknown): CompletionCounts | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const teachers = count(r.teachers);
  const [hosted, visited, debrief, complete] = [r.hosted, r.visited, r.debrief, r.complete].map(hidden);
  if (teachers === null || [hosted, visited, debrief, complete].includes(undefined)) return null;
  return {
    teachers,
    hosted: hosted as number | null,
    visited: visited as number | null,
    debrief: debrief as number | null,
    complete: complete as number | null,
  };
}

/**
 * The result of `completion_totals()` (script 029), checked. Anything of the
 * wrong shape gives null, so the page shows "n/a" rather than a guess.
 */
export function parseCompletionTotals(raw: unknown): CompletionTotals | null {
  const school = counts(raw);
  if (!school) return null;
  const r = raw as Record<string, unknown>;
  const visits = count(r.visits);
  if (visits === null || !Array.isArray(r.departments)) return null;
  const departments: CompletionTotals["departments"] = [];
  for (const d of r.departments) {
    const c = counts(d);
    const name = (d as Record<string, unknown> | null)?.department;
    if (!c || typeof name !== "string") return null;
    departments.push({ department: name, ...c });
  }
  return { ...school, visits, departments };
}
