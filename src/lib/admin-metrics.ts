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
