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
 *
 * The comparison (S4, task 36): when the report's survey is released, loadReportWithComparison also asks the
 * same function for the survey with the next-lower wave (chooseComparisonSurvey). It is compared only if the
 * database releases that one too.
 */

import { createClient } from "@/lib/supabase/server";
import {
  chooseComparisonSurvey,
  chooseReportSurvey,
  reportLoadFromAggregate,
  type ReportLoad,
  type ReportSurvey,
  type SurveyRow,
} from "./load.ts";
import type { ReportStats } from "./stats.ts";
import { isSurveyClosed } from "../survey-status.ts";
import { pickOpenSurvey } from "../survey-link.ts";
import { parseScanCounts, type ScanCounts, type Unavailable } from "../lead-tiles.ts";

export type { ReportLoad };

/** The released survey the report is compared against. */
export type ReportPrevious = { survey: ReportSurvey; stats: ReportStats; includesSynthetic: boolean };

if (typeof window !== "undefined") {
  throw new Error(
    "src/lib/report/data.ts was imported in the browser. It reads the session's cookies and must only be " +
      "used from server components or route handlers."
  );
}

type Supabase = Awaited<ReturnType<typeof createClient>>;

const asReportSurvey = (s: SurveyRow): ReportSurvey => ({ id: s.id, name: s.name, wave: s.wave });

/** The school's surveys, on the session client. */
async function readSurveys(supabase: Supabase, schoolId: string): Promise<SurveyRow[]> {
  // "school members can read surveys" already limits this to the reader's school.
  const { data: surveys, error } = await supabase
    .from("surveys")
    .select("id, name, wave, status, closes_at, created_at")
    .eq("school_id", schoolId);
  if (error) throw new Error(`Reading the school's surveys failed: ${error.message}`);
  return (surveys ?? []) as SurveyRow[];
}

/** One survey's aggregate as a page state. Totals only, never raw rows. */
async function aggregateLoad(supabase: Supabase, survey: ReportSurvey): Promise<ReportLoad> {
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

/**
 * Loads the aggregate for the lead's school's Culture Scan (S12): the latest closed survey, or the latest open
 * one while none has closed (chooseReportSurvey). Returns totals only, never raw rows. The page checks that a
 * school admin is signed in before calling this; `schoolId` is that admin's own `profiles.school_id`.
 */
export async function loadReportStats(schoolId: string | null): Promise<ReportLoad> {
  return (await loadReportWithComparison(schoolId, false)).load;
}

/**
 * loadReportStats, plus the released survey of the next-lower wave when the report's survey is released and
 * there is one (`previous`, else null). `/report` uses this; `/admin` needs no comparison.
 */
export async function loadReportWithComparison(
  schoolId: string | null,
  withComparison = true
): Promise<{ load: ReportLoad; previous: ReportPrevious | null }> {
  if (!schoolId) return { load: { status: "no-survey" }, previous: null };

  const supabase = await createClient();
  const surveys = await readSurveys(supabase, schoolId);
  const now = new Date();
  const chosen = chooseReportSurvey(surveys, now);
  if (!chosen) return { load: { status: "no-survey" }, previous: null };

  const load = await aggregateLoad(supabase, asReportSurvey(chosen));
  if (!withComparison || load.status !== "ok") return { load, previous: null };

  const other = chooseComparisonSurvey(surveys, chosen, now);
  if (!other) return { load, previous: null };
  const prev = await aggregateLoad(supabase, asReportSurvey(other));
  // Open, below the floor or refused: no comparison, and the deck is as it is without one.
  if (prev.status !== "ok") return { load, previous: null };
  return { load, previous: { survey: prev.survey, stats: prev.stats, includesSynthetic: prev.includesSynthetic } };
}

/** One survey as the leadership page reads it: its counts (tile 4) and its page state (tile 5). */
export type LeadScan = { survey: SurveyRow; counts: ScanCounts | Unavailable; load: ReportLoad | null };

export type LeadScans =
  | Unavailable
  | {
      /** Whether the school has any survey. */
      any: boolean;
      /** The newest open survey (as the dashboard picks it). */
      open: LeadScan | null;
      /** The latest closed survey (chooseReportSurvey among closed ones). */
      latest: LeadScan | null;
      /** The closed survey of the next-lower wave than `latest` (chooseComparisonSurvey). */
      previous: LeadScan | null;
    };

async function leadScan(supabase: Supabase, survey: SurveyRow): Promise<LeadScan> {
  const { data, error } = await supabase.rpc("culture_scan_aggregate", { p_survey: survey.id });
  if (error) {
    return { survey, counts: { unavailable: error.code === "PGRST202" ? "not-set-up" : "error" }, load: null };
  }
  const counts = parseScanCounts(data);
  return {
    survey,
    counts: counts ?? { unavailable: "error" },
    load: counts ? reportLoadFromAggregate(data, asReportSurvey(survey)) : null,
  };
}

/**
 * The leadership page's Culture Scan reads (task 47, tiles 4 and 5), on the session client: the school's open
 * survey, its latest closed one and the one before that, each with culture_scan_aggregate()'s counts (all three
 * asked at once). Totals only, as the report. Never throws: a failed read is `{unavailable}`.
 */
export async function loadLeadScans(schoolId: string, now: Date): Promise<LeadScans> {
  const supabase = await createClient();
  let surveys: SurveyRow[];
  try {
    surveys = await readSurveys(supabase, schoolId);
  } catch {
    return { unavailable: "error" };
  }
  const open = pickOpenSurvey(surveys, now);
  const closed = surveys.filter((s) => isSurveyClosed(s, now));
  const latest = closed.length ? chooseReportSurvey(closed, now) : null;
  const previous = latest ? chooseComparisonSurvey(surveys, latest, now) : null;
  const [o, l, p] = await Promise.all([
    open ? leadScan(supabase, open) : null,
    latest ? leadScan(supabase, latest) : null,
    previous ? leadScan(supabase, previous) : null,
  ]);
  return { any: surveys.length > 0, open: o, latest: l, previous: p };
}
