/**
 * One-time survey codes in the browser (requirement P4, script 027).
 *
 * A teacher's email holds a personal link, /survey/start#t=<token>. That page trades the token for the survey and
 * an anonymous one-time code (survey_link_for) and moves on to /survey/<id>#code=<code>, where the answers are sent
 * with the code (submit_survey). Both travel after '#', which browsers never send to the server, so neither ends up
 * in a request log. Nothing here logs or stores a token; the code is kept only in this device's progress for the
 * survey, until it is used.
 *
 * Pure: no imports, so `npm test` loads it directly.
 */

const TOKEN = /^[0-9a-f]{64}$/;
const CODE = /^[0-9a-f]{128}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A value from the part of a URL after '#', read like a query string ("#t=…", "#code=…"). */
export function readHashParam(hash: string, name: string): string | null {
  const params = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  const value = params.get(name);
  return value === null || value === "" ? null : value;
}

/** An emailed token: 64 lowercase hex characters (issue_survey_invitation). */
export function isToken(value: unknown): value is string {
  return typeof value === "string" && TOKEN.test(value);
}

/** A survey code: 128 lowercase hex characters (survey_link_for, demo_survey_code). */
export function isSurveyCode(value: unknown): value is string {
  return typeof value === "string" && CODE.test(value);
}

/** Where a code is used: the survey's page, the code after '#'. */
export function surveyCodePath(surveyId: string, code: string): string {
  return `/survey/${surveyId}#code=${code}`;
}

/**
 * The survey page for what survey_link_for returned (an array of { survey_id, code }), or null when it returned
 * nothing usable: an unknown token, or a survey that has closed.
 */
export function pathFromLink(data: unknown): string | null {
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== "object") return null;
  const { survey_id, code } = row as { survey_id?: unknown; code?: unknown };
  if (typeof survey_id !== "string" || !UUID.test(survey_id) || !isSurveyCode(code)) return null;
  return surveyCodePath(survey_id, code);
}

/** What submit_survey takes: every question's id with its answer, or null while any question is unanswered. */
export function buildAnswers(
  items: readonly { id: string }[],
  answers: Readonly<Record<string, number>>
): Record<string, number> | null {
  if (items.length === 0) return null;
  const out: Record<string, number> = {};
  for (const item of items) {
    const value = answers[item.id];
    if (!Number.isInteger(value) || value < 1 || value > 6) return null;
    out[item.id] = value;
  }
  return out;
}

export const START_LINK_BROKEN = "This link isn’t working. It may be for a survey that has closed.";
export const NO_CODE_MESSAGE = "To take this survey, open the link from your email.";
export const CODE_USED_MESSAGE = "This link has already been used to answer the survey.";
export const SURVEY_CLOSED_MESSAGE = "This survey isn’t taking answers any more, so yours weren’t saved.";
export const CODE_INVALID_MESSAGE =
  "This link isn’t valid for this survey. Open the link from your email again, or ask your school lead.";

export type SubmitOutcome = "used" | "closed" | "invalid" | "other";

/** submit_survey's refusals: 23505 a used code, P0001 a closed survey, 22023 a code (or answers) it won't take. */
export function submitOutcome(error: { code?: string | null } | null | undefined): SubmitOutcome {
  switch (error?.code) {
    case "23505":
      return "used";
    case "P0001":
      return "closed";
    case "22023":
      return "invalid";
    default:
      return "other";
  }
}

export function submitErrorMessage(error: { code?: string | null; message?: string | null }): string {
  switch (submitOutcome(error)) {
    case "used":
      return CODE_USED_MESSAGE;
    case "closed":
      return SURVEY_CLOSED_MESSAGE;
    case "invalid":
      return CODE_INVALID_MESSAGE;
    default:
      return "Your answers couldn’t be saved just now. Please try again in a moment.";
  }
}
