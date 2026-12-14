/**
 * The Culture Scan is reached by a per-school link, /survey/<surveyId> (requirement S6), not an environment variable.
 *
 * - isSurveyId: whether a link's id can be a survey (a uuid), checked before asking the database.
 * - progressKey / completedKey: this device's progress and "completed" mark, per survey, so finishing one wave
 *   doesn't mark the next as done.
 * - LEGACY_SURVEY_KEYS: the keys used before (v1, and v2 before S6), cleared once on load.
 * - pickOpenSurvey: the survey a school's dashboard card links to, the newest open one by wave, with "closed" as
 *   src/lib/survey-status.ts (and script 023's survey_is_open()) define it.
 *
 * Pure: imports only survey-status.ts, so `npm test` loads it directly.
 */
import { isSurveyClosed, type SurveyCloseFields } from "./survey-status.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isSurveyId(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

const PREFIX = "mentorful:culture-scan-v2";

export function progressKey(surveyId: string): string {
  return `${PREFIX}:${surveyId}:progress`;
}

export function completedKey(surveyId: string): string {
  return `${PREFIX}:${surveyId}:completed`;
}

/** v1's keys, and v2's before the survey id was part of them. */
export const LEGACY_SURVEY_KEYS = [
  "mentorful:culture-scan:progress",
  "mentorful:culture-scan:completed",
  "mentorful:culture-scan-v2:progress",
  "mentorful:culture-scan-v2:completed",
] as const;

export type OpenSurveyCandidate = SurveyCloseFields & {
  id: string;
  wave: number | null;
  created_at: string | null;
};

/** Descending, empty values last. */
function desc(a: number | null, b: number | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return b - a;
}

const time = (t: string | null) => (t === null ? null : Date.parse(t));

/** The newest open survey (by wave, then creation), or null when none of them is open. */
export function pickOpenSurvey<T extends OpenSurveyCandidate>(surveys: readonly T[], now: Date): T | null {
  const open = surveys.filter((s) => !isSurveyClosed(s, now));
  open.sort((a, b) => desc(a.wave, b.wave) || desc(time(a.created_at), time(b.created_at)));
  return open[0] ?? null;
}
