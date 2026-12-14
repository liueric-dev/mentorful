/**
 * Sending Culture Scan links (requirement P4, task 21; the database half is script 027).
 *
 * The school lead presses one button on /admin/survey. For each person on the roster who hasn't been sent a link,
 * the server asks the database for that person's token (issue_survey_invitation, which needs the server's
 * SURVEY_SEND_KEY), puts it in /survey/start#t=<token>, and emails it through Resend's HTTP API. If the email can't
 * be sent, the invitation is withdrawn, so the person still shows as not sent. One link per person and survey; there
 * is no resend (P13).
 *
 * The demo school never emails (a visitor signed in as its lead can put any address on the roster). There, each
 * press withdraws every demo invitation for the survey and issues fresh links for the whole roster, shown on the page
 * instead. Earlier visitors' demo links stop working, which is harmless in the sandbox. Decided by school id.
 *
 * Nothing here logs a token, a link or an email body: logs carry profile ids, status codes and error codes only.
 *
 * Pure apart from the injected calls (`issue`, `withdraw`, `deliver`, the clock), so `npm test` runs it with
 * `fetch` mocked. Imports only ./demo.ts, which has no imports.
 */
import { DEMO_SCHOOL_ID } from "./demo.ts";

export const SURVEY_EMAIL_FROM = "Mentorful <no-reply@mail.etotheric.com>";
export const SURVEY_EMAIL_SUBJECT = "Your school's Culture Scan";
export const RESEND_EMAILS_URL = "https://api.resend.com/emails";

/** Resend's default limit is 2 requests a second: one send every 500 ms. */
export const SEND_INTERVAL_MS = 500;
/** Stop starting new sends after this long, inside the page's 60 s limit; pressing again carries on. */
export const SEND_BUDGET_MS = 45_000;

export function isDemoSchool(schoolId: string | null | undefined): boolean {
  return schoolId === DEMO_SCHOOL_ID;
}

/**
 * The site's origin for the emailed link, from the request's headers, as /auth/callback takes it from the request.
 * Uses the host Next has already checked a server action's Origin header against. https, except on localhost.
 */
export function originFromHeaders(get: (name: string) => string | null): string | null {
  const first = (v: string | null) => (v ? v.split(",")[0].trim() : "");
  const host = first(get("x-forwarded-host")) || first(get("host"));
  if (!host || !/^[a-z0-9.-]+(:\d{1,5})?$/i.test(host)) return null;
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
  const proto = first(get("x-forwarded-proto")) || (local ? "http" : "https");
  if (proto !== "https" && !(proto === "http" && local)) return null;
  return `${proto}://${host}`;
}

/** The personal link: the token after '#', which the browser never sends to the server. */
export function surveyStartLink(origin: string, token: string): string {
  return `${origin}/survey/start#t=${token}`;
}

export type SurveyEmail = { subject: string; text: string; html: string };

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** The email: what the survey is, that it is anonymous, and that the link works once and doesn't sign you in. */
export function buildSurveyEmail(link: string): SurveyEmail {
  const paragraphs = [
    "Hello,",
    "Your school is running the School Culture Scan: twenty-six questions, about six minutes. It asks about the " +
      "school around you, such as who you can go to when something goes wrong and whether colleagues pull in the " +
      "same direction. There are no right answers, and none of it is about your teaching.",
    "Your answers are anonymous. This link is yours and works once. It doesn't sign you in: when you open it, it " +
      "is swapped for an anonymous one-time code, and your answers are never stored with your name or this email. " +
      "Your school sees only the whole staff's pattern.",
  ];
  const closing = "If you'd rather not take part, you can ignore this email.";

  const text = [...paragraphs, `Take the Culture Scan: ${link}`, closing].join("\n\n") + "\n";
  const html =
    paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("\n") +
    `\n<p><a href="${escapeHtml(link)}">Take the Culture Scan</a></p>` +
    `\n<p>${escapeHtml(closing)}</p>\n`;
  return { subject: SURVEY_EMAIL_SUBJECT, text, html };
}

/** The request to Resend's send-email endpoint. */
export function resendRequest(apiKey: string, to: string, email: SurveyEmail): { url: string; init: RequestInit } {
  return {
    url: RESEND_EMAILS_URL,
    init: {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: SURVEY_EMAIL_FROM, to: [to], subject: email.subject, text: email.text, html: email.html }),
    },
  };
}

export type DeliverResult = { ok: true } | { ok: false; reason: string };

/** Sends one email through Resend. Never throws; the reason is a status code or an error name, never the body sent. */
export async function deliverViaResend(
  fetchImpl: typeof fetch,
  apiKey: string,
  to: string,
  email: SurveyEmail
): Promise<DeliverResult> {
  const { url, init } = resendRequest(apiKey, to, email);
  try {
    const res = await fetchImpl(url, init);
    if (res.ok) return { ok: true };
    let name = "";
    try {
      const body = (await res.json()) as { name?: unknown };
      if (typeof body?.name === "string") name = ` ${body.name}`;
    } catch {
      // No JSON body: the status is enough.
    }
    return { ok: false, reason: `HTTP ${res.status}${name}` };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.name : "network error" };
  }
}

export type RosterPerson = { id: string; name: string; email: string | null };
type DbError = { code?: string | null; message?: string | null };

export type SendDeps = {
  people: readonly RosterPerson[];
  /** Profile ids that already have an invitation for the survey (survey_invitations_sent). */
  alreadySent: ReadonlySet<string>;
  demo: boolean;
  origin: string;
  issue: (profileId: string) => PromiseLike<{ token: string | null; error: DbError | null }>;
  withdraw: (profileId: string) => PromiseLike<{ error: DbError | null }>;
  /** Real schools only. */
  deliver: (to: string, email: SurveyEmail) => Promise<DeliverResult>;
  log?: (...args: unknown[]) => void;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  budgetMs?: number;
  intervalMs?: number;
};

export type SendResult = {
  demo: boolean;
  /** Emailed (real school) or shown (demo). */
  sent: number;
  /** Not sent; withdrawn, so they still show as not sent. */
  failed: number;
  /** Already had a link, or no email address. */
  skipped: number;
  /** Not reached before the time budget ran out: press again. */
  left: number;
  /** The demo's names and links, to show on the page; null for a real school. */
  links: { name: string; link: string }[] | null;
  /** Why sending stopped early, if it did. */
  error: string | null;
};

const REFUSED = "The database refused to issue links. Check that SURVEY_SEND_KEY matches the key stored for this site.";

/** Issues (and, for a real school, emails) the links. See the file comment for the two branches. */
export async function sendLinks(deps: SendDeps): Promise<SendResult> {
  const log = deps.log ?? console.error;
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const budget = deps.budgetMs ?? SEND_BUDGET_MS;
  const interval = deps.intervalMs ?? SEND_INTERVAL_MS;
  const result: SendResult = {
    demo: deps.demo,
    sent: 0,
    failed: 0,
    skipped: 0,
    left: 0,
    links: deps.demo ? [] : null,
    error: null,
  };

  if (deps.demo) {
    // Every press starts over: earlier demo links are withdrawn, everyone gets a fresh one on screen.
    for (const id of deps.alreadySent) {
      const { error } = await deps.withdraw(id);
      if (error) {
        log("[survey-send] demo withdraw failed:", id, error.code ?? "");
        result.error = error.code === "42501" ? REFUSED : "Couldn’t clear the earlier demo links. Try again.";
        return result;
      }
    }
    for (const person of deps.people) {
      if (!person.email) {
        result.skipped++;
        continue;
      }
      const { token, error } = await deps.issue(person.id);
      if (error || !token) {
        log("[survey-send] demo issue failed:", person.id, error?.code ?? "no token");
        if (error?.code === "42501") {
          result.error = REFUSED;
          return result;
        }
        result.failed++;
        continue;
      }
      result.links!.push({ name: person.name, link: surveyStartLink(deps.origin, token) });
      result.sent++;
    }
    return result;
  }

  const start = now();
  let lastSend = -Infinity;
  const todo = deps.people.filter((p) => {
    if (deps.alreadySent.has(p.id) || !p.email) {
      result.skipped++;
      return false;
    }
    return true;
  });

  for (let i = 0; i < todo.length; i++) {
    const person = todo[i];
    if (now() - start >= budget) {
      result.left = todo.length - i;
      break;
    }

    const { token, error } = await deps.issue(person.id);
    if (error || !token) {
      log("[survey-send] issue failed:", person.id, error?.code ?? "no token");
      if (error?.code === "42501") {
        result.error = REFUSED;
        result.left = todo.length - i;
        return result;
      }
      if (error?.code === "23505") result.skipped++; // sent meanwhile, by another press
      else result.failed++;
      continue;
    }

    const wait = lastSend + interval - now();
    if (wait > 0) await sleep(wait);
    lastSend = now();

    let delivered: DeliverResult;
    try {
      delivered = await deps.deliver(person.email!, buildSurveyEmail(surveyStartLink(deps.origin, token)));
    } catch (e) {
      delivered = { ok: false, reason: e instanceof Error ? e.name : "error" };
    }
    if (delivered.ok) {
      result.sent++;
      continue;
    }

    result.failed++;
    log("[survey-send] email failed:", person.id, delivered.reason);
    const { error: withdrawError } = await deps.withdraw(person.id);
    if (withdrawError) {
      // The person shows as sent without an email; only a resend (P13) could fix it.
      log("[survey-send] withdraw after a failed email failed:", person.id, withdrawError.code ?? "");
    }
  }
  return result;
}
