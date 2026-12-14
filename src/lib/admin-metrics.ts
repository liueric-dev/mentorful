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
 * `strategic_alignment()` (scripts 028, 044): `{submitted, aligned, priority,
 * hidden}`, with both counts null under 5 submitted records (P1), `aligned`
 * null when the cycle has no priority, and, since 044 (P17), `aligned` null
 * when it is under 5 (`hidden.aligned` "few") or fewer than 5 records are not
 * aligned ("most"). A hidden `aligned` reads as its reason, never "n/a".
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
  if (submitted === null || submitted === 0) return { value: "n/a", note: "not available" };
  if (r.aligned === null) {
    // Hidden by the database (044). A reason it doesn't name reads "hidden", which is true whatever it was.
    const hidden = r.hidden;
    const reason =
      hidden && typeof hidden === "object" && !Array.isArray(hidden)
        ? (hidden as Record<string, unknown>).aligned
        : undefined;
    const label = reason === "few" || reason === "most" ? HIDDEN_LABEL[reason] : HIDDEN_LABEL.secondary;
    return { value: label, note: `of ${submitted} records tagged ${priority}` };
  }
  if (aligned === null || aligned > submitted) {
    return { value: "n/a", note: "not available" };
  }
  return {
    value: wholePercent(aligned, submitted),
    note: `${aligned} of ${submitted} records tagged ${priority}`,
  };
}

/**
 * Why the database hid a participation count (scripts 029, 037):
 *  - "few": under 5, zero included (P1);
 *  - "most": fewer than 5 people left out, so the count would name them (P14);
 *  - "secondary": shown on its own it would let a hidden count in the same
 *    column be worked out by subtraction from the school total (P14).
 */
export type HiddenReason = "few" | "most" | "secondary";

/** What each hidden count reads as on the page. */
export const HIDDEN_LABEL: Record<HiddenReason, string> = {
  few: "fewer than 5",
  most: "all but fewer than 5",
  secondary: "hidden",
};

/** What a hidden count reads as when the database didn't say why (029, before 037): under 5 (P1). */
export const HIDDEN_COUNT = HIDDEN_LABEL.few;

/**
 * A participation cell (requirement D1): `count` as a whole percent of
 * `teachers`. A null count was hidden by the database and reads as its
 * reason's label ("fewer than 5" when no reason is given); it is never turned
 * into a number.
 */
export function participationPercent(
  count: number | null,
  teachers: number,
  reason?: HiddenReason,
): string {
  if (count === null) return HIDDEN_LABEL[reason ?? "few"];
  if (!(teachers > 0)) return "n/a";
  return wholePercent(count, teachers);
}

export const MEASURES = ["hosted", "visited", "debrief", "complete"] as const;

export type Measure = (typeof MEASURES)[number];

export type CompletionCounts = {
  teachers: number;
  hosted: number | null;
  visited: number | null;
  debrief: number | null;
  complete: number | null;
  /** Why each null measure is hidden; a shown measure has no key. */
  hidden: Partial<Record<Measure, HiddenReason>>;
};

export type CompletionTotals = CompletionCounts & {
  visits: number;
  departments: (CompletionCounts & { department: string })[];
};

function hiddenCount(value: unknown): number | null | undefined {
  if (value === null) return null;
  return count(value) ?? undefined;
}

function isReason(value: unknown): value is HiddenReason {
  return value === "few" || value === "most" || value === "secondary";
}

function counts(raw: unknown): CompletionCounts | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const teachers = count(r.teachers);
  if (teachers === null) return null;

  // Before 037 there is no "hidden": every null was under 5 (P1).
  const given = r.hidden;
  if (given !== undefined && (!given || typeof given !== "object" || Array.isArray(given))) return null;
  const reasons = given as Record<string, unknown> | undefined;

  const result: CompletionCounts = {
    teachers,
    hosted: null,
    visited: null,
    debrief: null,
    complete: null,
    hidden: {},
  };
  for (const m of MEASURES) {
    const value = hiddenCount(r[m]);
    if (value === undefined) return null;
    const reason = reasons?.[m];
    if (value !== null) {
      // A number with a reason to hide it is contradictory: show nothing rather than guess.
      if (reason !== undefined) return null;
      result[m] = value;
      continue;
    }
    // A null the database names no known reason for reads "hidden", which is true whatever the reason was.
    result.hidden[m] = reasons === undefined ? "few" : isReason(reason) ? reason : "secondary";
  }
  return result;
}

/**
 * The result of `completion_totals()` (scripts 029, 037), checked. Anything of
 * the wrong shape gives null, so the page shows "n/a" rather than a guess.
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
