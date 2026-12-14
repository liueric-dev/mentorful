/**
 * Launching and closing a Culture Scan from /admin/survey (requirement S4, task 35; script 038). Pure helpers so
 * `npm test` can load them: the close date from the form, and the database's refusals in words.
 *
 * The database decides everything (launch_survey() and close_survey(), both checking the caller is a lead of
 * the survey's school); these only turn input and errors into something the page can show.
 */

/** What close_survey() says for any survey of the demo school, and what the page shows in place of "Close now". */
export const DEMO_CLOSE_NOTE = "Surveys can't be closed in the demo; a school lead closes them here";

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The date input's minimum: today, in UTC (a survey closes at the end of its close date, UTC). */
export function todayUtc(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/**
 * The close date a lead picked (a date input's `YYYY-MM-DD`, or empty for none) as the moment the survey closes:
 * the end of that day, UTC. Schools have no time zone in the data, so UTC it is, said on the form.
 */
export function closesAtFromDate(
  value: unknown,
  now: Date
): { ok: true; closesAt: string | null } | { ok: false; error: string } {
  const text = typeof value === "string" ? value.trim() : "";
  if (text === "") return { ok: true, closesAt: null };
  const m = DATE.exec(text);
  if (!m) return { ok: false, error: "The close date isn't a real date." };
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const day = new Date(Date.UTC(y, mo - 1, d));
  if (day.getUTCFullYear() !== y || day.getUTCMonth() !== mo - 1 || day.getUTCDate() !== d) {
    return { ok: false, error: "The close date isn't a real date." };
  }
  const closesAt = `${text}T23:59:59Z`;
  if (new Date(closesAt).getTime() <= now.getTime()) {
    return { ok: false, error: "The close date must be in the future." };
  }
  return { ok: true, closesAt };
}

type DbError = { code?: string | null; message?: string | null };

/** PGRST202: the function isn't in the API's schema cache, i.e. 038 isn't on this database yet. */
function notSetUp(error: DbError): boolean {
  return error.code === "PGRST202";
}

export function launchErrorMessage(error: DbError): string {
  if (notSetUp(error)) return "Starting a Culture Scan isn't set up on this site yet.";
  if (error.code === "42501") return "Only your school's lead can start a Culture Scan.";
  if (error.code === "22023") return "The close date must be in the future.";
  return `Couldn't start the Culture Scan: ${error.message ?? "unknown error"}`;
}

export function closeErrorMessage(error: DbError): string {
  if (notSetUp(error)) return "Closing a Culture Scan isn't set up on this site yet.";
  if (error.code === "42501") {
    return error.message === DEMO_CLOSE_NOTE ? DEMO_CLOSE_NOTE : "Only your school's lead can close this survey.";
  }
  if (error.code === "22023") return "This survey is already closed.";
  return `Couldn't close the survey: ${error.message ?? "unknown error"}`;
}

/** The wave a launch will take, as the page shows it: the school's highest + 1, or 1. The database decides. */
export function nextWave(surveys: Array<{ wave: number | null }>): number {
  return surveys.reduce((max, s) => (s.wave !== null && s.wave > max ? s.wave : max), 0) + 1;
}
