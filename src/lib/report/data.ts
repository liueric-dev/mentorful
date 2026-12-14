/**
 * Server-only data access for the Culture Scan report.
 *
 * Which survey: the signed-in lead's own school's, read on the session client and chosen by chooseReportSurvey
 * (load.ts). No environment variable is involved (S12).
 *
 * The report reads totals, never answers (P6). `public.culture_scan_aggregate(survey)` (script 022) runs in
 * the database and returns respondent counts, per-dimension means and SDs, and the covariance of dimension
 * scores; survey_responses itself stays unreadable to everyone but the service role. The call goes through the
 * caller's SESSION client, so the database decides who may see it: a school admin, for a survey of their own
 * school. The service key plays no part in the report (O3).
 *
 * The database also decides what may be shown (script 023): nothing but counts while the survey is open or
 * when it closed under the participation floor (30 respondents or 60% of the school's profiles, whichever is
 * higher), and never more than the count under 5. reportLoadFromAggregate (load.ts) turns that into a page
 * state; only a released result reaches the math.
 *
 * All answers to the survey count, synthetic or not (P9: in this copy only the demo sandbox holds synthetic
 * rows). `includesSynthetic` comes from the aggregate's synthetic_n, so the amber banner shows whenever
 * synthetic answers are in the numbers.
 */

import { createClient } from "@/lib/supabase/server";
import { chooseReportSurvey, reportLoadFromAggregate, type ReportLoad, type SurveyRow } from "./load.ts";

export type { ReportLoad };

if (typeof window !== "undefined") {
  throw new Error(
    "src/lib/report/data.ts was imported in the browser. It reads the session's cookies and must only be " +
      "used from server components or route handlers."
  );
}

/**
 * Loads the aggregate for the lead's school's Culture Scan (S12): the latest closed survey, or the latest open
 * one while none has closed (chooseReportSurvey). Returns totals only, never raw rows. The page checks that a
 * school admin is signed in before calling this; `schoolId` is that admin's own `profiles.school_id`.
 */
export async function loadReportStats(schoolId: string | null): Promise<ReportLoad> {
  if (!schoolId) return { status: "no-survey" };

  const supabase = await createClient();
  // "school members can read surveys" already limits this to the reader's school.
  const { data: surveys, error: surveysError } = await supabase
    .from("surveys")
    .select("id, name, wave, status, closes_at, created_at")
    .eq("school_id", schoolId);
  if (surveysError) throw new Error(`Reading the school's surveys failed: ${surveysError.message}`);

  const chosen = chooseReportSurvey((surveys ?? []) as SurveyRow[], new Date());
  if (!chosen) return { status: "no-survey" };
  const survey = { id: chosen.id, name: chosen.name, wave: chosen.wave };

  const { data, error } = await supabase.rpc("culture_scan_aggregate", { p_survey: survey.id });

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
        "The database refused the report: your account is not a school admin, or the survey is not one of " +
        "your school's.",
    };
  }
  if (error) throw new Error(`culture_scan_aggregate failed: ${error.message}`);

  return reportLoadFromAggregate(data, survey);
}
