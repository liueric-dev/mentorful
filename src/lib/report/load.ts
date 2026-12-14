/**
 * What the report shows for a given aggregate: pure, no Supabase, so `npm test` covers every state.
 *
 * `culture_scan_aggregate()` (script 023) decides the state in the database: `open` while the survey is not
 * closed, `below-floor` when it closed under the participation floor, `released` otherwise (requirements P11,
 * P2, P1, P5). Only `released` reaches the math in stats.ts, which needs at least 3 respondents; anything else
 * becomes a message, so one or two respondents can never crash the page (S11).
 */

import { reportStatsFromAggregate, type CultureScanAggregate, type ReportStats } from "./stats.ts";

export type ReportLoad =
  | { status: "ok"; stats: ReportStats; surveyId: string; includesSynthetic: boolean }
  | { status: "open"; surveyId: string; n: number }
  | { status: "below-floor"; surveyId: string; n: number; floor: number }
  | { status: "misconfigured"; message: string };

/** Maps the database's answer to a page state. Never throws for an open or below-floor answer, at any n. */
export function reportLoadFromAggregate(data: unknown, surveyId: string): ReportLoad {
  const agg = (data ?? {}) as Partial<CultureScanAggregate>;

  switch (agg.status) {
    case "open":
      return { status: "open", surveyId, n: agg.n ?? 0 };
    case "below-floor":
      return { status: "below-floor", surveyId, n: agg.n ?? 0, floor: agg.floor ?? 0 };
    case "released": {
      const full = agg as CultureScanAggregate;
      return {
        status: "ok",
        stats: reportStatsFromAggregate(full),
        surveyId,
        includesSynthetic: full.synthetic_n > 0,
      };
    }
    default:
      // 022's function had no status. Showing its numbers would skip the floor and the release rule.
      return {
        status: "misconfigured",
        message:
          "The database's culture_scan_aggregate does not report a release status. Apply script 023, then " +
          "reload the API's schema cache (notify pgrst, 'reload schema';).",
      };
  }
}
