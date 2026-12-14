/**
 * Server-only data access for the Culture Scan report.
 *
 * The report reads totals, never answers (P6). `public.culture_scan_aggregate(survey)` (script 022) runs in
 * the database and returns respondent counts, per-dimension means and SDs, and the covariance of dimension
 * scores; survey_responses itself stays unreadable to everyone but the service role. The call goes through the
 * caller's SESSION client, so the database decides who may see it: a school admin, for a survey of their own
 * school. The service key plays no part in the report (O3).
 *
 * All answers to the survey count, synthetic or not (P9: in this copy only the demo sandbox holds synthetic
 * rows). `includesSynthetic` comes from the aggregate's synthetic_n, so the amber banner shows whenever
 * synthetic answers are in the numbers.
 */

import { createClient } from "@/lib/supabase/server";
import { reportStatsFromAggregate, type CultureScanAggregate, type ReportStats } from "./stats.ts";

if (typeof window !== "undefined") {
  throw new Error(
    "src/lib/report/data.ts was imported in the browser. It reads the session's cookies and must only be " +
      "used from server components or route handlers."
  );
}

/**
 * TODO: the real participation floor is >= 30 respondents OR 60% of faculty,
 * whichever is higher. Faculty headcount isn't modelled yet, so for now the
 * report only requires that responses exist.
 */
export const MIN_RESPONDENTS = 1;

export type ReportLoad =
  | { status: "ok"; stats: ReportStats; surveyId: string; includesSynthetic: boolean }
  | { status: "no-data"; surveyId: string }
  | { status: "below-floor"; surveyId: string; n: number; floor: number }
  | { status: "misconfigured"; message: string };

/**
 * Loads the aggregate for the Culture Scan survey. Returns ReportStats only —
 * never raw rows. The page checks that a school admin is signed in before calling this.
 */
export async function loadReportStats(): Promise<ReportLoad> {
  const surveyId = process.env.NEXT_PUBLIC_CULTURE_SCAN_SURVEY_ID;
  if (!surveyId) {
    return {
      status: "misconfigured",
      message: "Missing NEXT_PUBLIC_CULTURE_SCAN_SURVEY_ID in .env.local.",
    };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("culture_scan_aggregate", { p_survey: surveyId });

  if (error?.code === "PGRST202") {
    // "Not in the API's schema cache", not "does not exist": see CLAUDE.md on PGRST202.
    return {
      status: "misconfigured",
      message:
        "The database function culture_scan_aggregate is not in the API's schema cache. Apply script 022 if " +
        "it isn't yet, then reload the cache: run notify pgrst, 'reload schema'; or use Dashboard → Settings " +
        "→ API → Reload schema cache.",
    };
  }
  if (error?.code === "42501") {
    return {
      status: "misconfigured",
      message:
        "The database refused the report: the survey in NEXT_PUBLIC_CULTURE_SCAN_SURVEY_ID is not a survey " +
        "of your school, or your account is not a school admin.",
    };
  }
  if (error) throw new Error(`culture_scan_aggregate failed: ${error.message}`);

  const agg = data as CultureScanAggregate;
  if (agg.n === 0 && agg.dropped === 0) return { status: "no-data", surveyId };
  if (agg.n < MIN_RESPONDENTS) {
    return { status: "below-floor", surveyId, n: agg.n, floor: MIN_RESPONDENTS };
  }

  return {
    status: "ok",
    stats: reportStatsFromAggregate(agg),
    surveyId,
    includesSynthetic: agg.synthetic_n > 0,
  };
}
