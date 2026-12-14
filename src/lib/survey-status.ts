/**
 * When a Culture Scan survey counts as closed: the app's copy of the one definition in the database.
 *
 *     closed = status = 'closed' or closes_at <= now
 *
 * `public.survey_is_open()` (script 023) is "exists and not closed" by exactly this rule, and
 * `culture_scan_aggregate()` releases results only once it returns false (requirement P5). A draft or active
 * survey with no close date is open. If you change one, change the other: the report picks its survey with
 * this function and then asks the database, so a mismatch shows the wrong survey's state.
 *
 * Pure: no imports, so `npm test` loads it directly and any page or script can use it.
 */

export type SurveyCloseFields = { status: string | null; closes_at: string | null };

export function isSurveyClosed(survey: SurveyCloseFields, now: Date): boolean {
  if (survey.status === "closed") return true;
  if (survey.closes_at === null) return false;
  return Date.parse(survey.closes_at) <= now.getTime();
}
