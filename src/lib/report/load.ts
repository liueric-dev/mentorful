/**
 * What the report shows for a given aggregate: pure, no Supabase, so `npm test` covers every state.
 *
 * `culture_scan_aggregate()` (script 023) decides the state in the database: `open` while the survey is not
 * closed, `below-floor` when it closed under the participation floor, `released` otherwise (requirements P11,
 * P2, P1, P5). Only `released` reaches the math in stats.ts, which needs at least 3 respondents; anything else
 * becomes a message, so one or two respondents can never crash the page (S11).
 */

import { reportStatsFromAggregate, type CultureScanAggregate, type ReportStats } from "./stats.ts";
import { isSurveyClosed, type SurveyCloseFields } from "../survey-status.ts";

/** The survey a report is about, as the page names it. */
export type ReportSurvey = { id: string; name: string; wave: number | null };

/** A row of `surveys` as the report reads it (session client, the lead's own school). */
export type SurveyRow = ReportSurvey & SurveyCloseFields & { created_at: string | null };

export type ReportLoad =
  | { status: "ok"; stats: ReportStats; survey: ReportSurvey; includesSynthetic: boolean }
  | { status: "open"; survey: ReportSurvey; n: number }
  | { status: "below-floor"; survey: ReportSurvey; n: number; floor: number }
  | { status: "no-survey" }
  | { status: "misconfigured"; message: string };

/** Descending order with empty values last. */
function desc(a: number | null, b: number | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return b - a;
}

const time = (t: string | null) => (t === null ? null : Date.parse(t));

/** Newest first: by wave, then close date, then creation. */
function newestFirst(a: SurveyRow, b: SurveyRow): number {
  return desc(a.wave, b.wave) || desc(time(a.closes_at), time(b.closes_at)) || desc(time(a.created_at), time(b.created_at));
}

/**
 * Which of the school's surveys the report is about (S12): the latest closed one, by the database's definition
 * of closed (src/lib/survey-status.ts, script 023). If none has closed, the latest open one, so the page can say
 * how many have answered so far. Null when the school has no survey.
 */
export function chooseReportSurvey(surveys: SurveyRow[], now: Date): SurveyRow | null {
  const closed = surveys.filter((s) => isSurveyClosed(s, now)).sort(newestFirst);
  if (closed.length) return closed[0];
  return [...surveys].sort(newestFirst)[0] ?? null;
}

/**
 * The survey the report compares against (S4, task 36): the school's survey with the next-lower wave than the
 * report's, closed (newest first among closed surveys of that wave). Null when the report's survey has no wave,
 * when no survey has a lower wave, or when none of the next-lower wave has closed: an older wave is never
 * skipped to. The caller still needs the database to call it released before comparing.
 */
export function chooseComparisonSurvey(surveys: SurveyRow[], report: SurveyRow, now: Date): SurveyRow | null {
  const wave = report.wave;
  if (wave === null) return null;
  const lower = surveys.filter((s) => s.id !== report.id && s.wave !== null && s.wave < wave);
  if (!lower.length) return null;
  const next = Math.max(...lower.map((s) => s.wave as number));
  return lower.filter((s) => s.wave === next && isSurveyClosed(s, now)).sort(newestFirst)[0] ?? null;
}

/** "School Culture Scan · wave 1", or the name alone when the survey has no wave. */
export function surveyLabel(survey: ReportSurvey): string {
  return survey.wave === null ? survey.name : `${survey.name} · wave ${survey.wave}`;
}

/** Maps the database's answer to a page state. Never throws for an open or below-floor answer, at any n. */
export function reportLoadFromAggregate(data: unknown, survey: ReportSurvey): ReportLoad {
  const agg = (data ?? {}) as Partial<CultureScanAggregate>;

  switch (agg.status) {
    case "open":
      return { status: "open", survey, n: agg.n ?? 0 };
    case "below-floor":
      return { status: "below-floor", survey, n: agg.n ?? 0, floor: agg.floor ?? 0 };
    case "released": {
      const full = agg as CultureScanAggregate;
      return {
        status: "ok",
        stats: reportStatsFromAggregate(full),
        survey,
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
