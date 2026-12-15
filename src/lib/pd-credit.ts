/**
 * PD credit requests (requirement H7, P19; task 48, script 051): a teacher sends an ended cycle's hours to the
 * school lead, who approves them or returns them with a note. This file works out, for the teacher, each cycle's
 * status and what a send would freeze, and, for the lead, the waiting and decided lists. Pure, so `npm test`
 * covers every rule.
 *
 * What a send freezes is the database's call (send_pd_credit_request() and its helper pd_credit_records()); the
 * review list here is worked out the same way so the teacher sees it before sending:
 *  - the teacher's submitted records of the cycle whose pairing is approved (LearningRow.creditable);
 *  - minutes by H5 (creditedMinutes), rounded to whole minutes per record (decided 2026-12-14), over 0 only, so
 *    a record without times is never disclosed;
 *  - none already in one of the teacher's sent or approved requests;
 *  - ordered by visit date, then debrief date (missing ones last), then the record's id.
 * A cycle can be sent once it has ended (C13, `cycleHasEnded`, against the real date as the database's
 * current_date is).
 *
 * Dates shown (decided 2026-12-14): in the demo school a sent or decided date later than DEMO_TODAY is shown as
 * DEMO_TODAY, so a visitor's request matches the demo's calendar; the stored times stay real, and a real school
 * sees real dates (`creditDay`).
 *
 * The words promise no credit (H4, T6): "Your school lead confirms the hours. Your district or sponsor decides
 * the credit."
 */

import { formatHours } from "./activity-time.ts";
import { cycleHasEnded, cyclesNewestFirst, showCycleDate } from "./cycles.ts";
import { DEMO_SCHOOL_ID, DEMO_TODAY } from "./demo.ts";
import type { LearningRow } from "./learning-record.ts";

/** The line under every PD credit list and on the review step (H4, T6). */
export const CREDIT_PROMISE = "Your school lead confirms the hours. Your district or sponsor decides the credit.";

/** The four steps of "How PD credit works here" (H4, changed by task 48). */
export const CREDIT_STEPS = [
  "Log each visit with its times.",
  "When a cycle ends, send its hours to your school lead.",
  "Your lead confirms them.",
  "Your district or sponsor decides the credit.",
] as const;

/** The longest return note (051's CHECK). */
export const MAX_NOTE_LENGTH = 500;

export type CreditRole = "visited" | "hosted";

/** One record of a request, as 051 freezes it (dates `YYYY-MM-DD`, clock times `HH:MM:SS`, or null). */
export type CreditRecord = {
  log_id: string;
  role: CreditRole;
  partner_id: string | null;
  partner_name: string;
  visit_date: string | null;
  visit_start: string | null;
  visit_end: string | null;
  debrief_date: string | null;
  debrief_start: string | null;
  debrief_end: string | null;
  minutes: number;
};

export type CreditStatus = "sent" | "approved" | "returned";

/** A row of public.pd_credit_requests, as the session client reads it. */
export type CreditRequest = {
  id: string;
  cycle_id: string;
  teacher_id: string;
  status: CreditStatus;
  sent_at: string;
  cycle_name: string;
  academic_year: string | null;
  teacher_name: string;
  department: string | null;
  minutes: number;
  records: CreditRecord[];
  decided_by_name: string | null;
  decided_at: string | null;
  note: string | null;
};

/** The columns the pages select. */
export const CREDIT_REQUEST_COLUMNS =
  "id, cycle_id, teacher_id, status, sent_at, cycle_name, academic_year, teacher_name, department, minutes, " +
  "records, decided_by_name, decided_at, note";

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

function parseRecord(raw: unknown): CreditRecord | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const role = r.role === "visited" || r.role === "hosted" ? r.role : null;
  const logId = str(r.log_id);
  if (!role || !logId || typeof r.minutes !== "number" || !Number.isFinite(r.minutes)) return null;
  return {
    log_id: logId,
    role,
    partner_id: str(r.partner_id),
    partner_name: str(r.partner_name) ?? "A colleague",
    visit_date: str(r.visit_date),
    visit_start: str(r.visit_start),
    visit_end: str(r.visit_end),
    debrief_date: str(r.debrief_date),
    debrief_start: str(r.debrief_start),
    debrief_end: str(r.debrief_end),
    minutes: r.minutes,
  };
}

/** A request as read, or null when it isn't one (a row the page can't show is left out, never guessed at). */
export function parseCreditRequest(raw: unknown): CreditRequest | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const status = r.status === "sent" || r.status === "approved" || r.status === "returned" ? r.status : null;
  const id = str(r.id);
  const cycleId = str(r.cycle_id);
  const sentAt = str(r.sent_at);
  if (!status || !id || !cycleId || !sentAt || typeof r.minutes !== "number" || !Array.isArray(r.records)) return null;
  const records = r.records.map(parseRecord);
  if (records.some((x) => x === null)) return null;
  return {
    id,
    cycle_id: cycleId,
    teacher_id: str(r.teacher_id) ?? "",
    status,
    sent_at: sentAt,
    cycle_name: str(r.cycle_name) ?? "A cycle",
    academic_year: str(r.academic_year),
    teacher_name: str(r.teacher_name) ?? "A teacher",
    department: str(r.department),
    minutes: r.minutes,
    records: records as CreditRecord[],
    decided_by_name: str(r.decided_by_name),
    decided_at: str(r.decided_at),
    note: str(r.note),
  };
}

export function parseCreditRequests(raw: unknown): CreditRequest[] {
  return Array.isArray(raw) ? raw.map(parseCreditRequest).filter((x): x is CreditRequest => x !== null) : [];
}

// ------------------------------------------------------------------------------------------------ dates

/**
 * The day a sent or decided time is shown as (`YYYY-MM-DD`, UTC): its own day, except in the demo school, where a
 * day later than DEMO_TODAY is shown as DEMO_TODAY (decided 2026-12-14). Null for a missing or bad time.
 */
export function creditDay(iso: string | null, schoolId: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const day = d.toISOString().slice(0, 10);
  return schoolId === DEMO_SCHOOL_ID && day > DEMO_TODAY ? DEMO_TODAY : day;
}

/** "Dec 21, 2025" for a sent or decided time, by `creditDay`'s rule; "" when there is none. */
export function showCreditDate(iso: string | null, schoolId: string | null | undefined): string {
  return showCycleDate(creditDay(iso, schoolId)) ?? "";
}

/** "Dec 21" (no year), by `creditDay`'s rule. */
export function showCreditDay(iso: string | null, schoolId: string | null | undefined): string {
  return showCreditDate(iso, schoolId).replace(/, \d{4}$/, "");
}

// ------------------------------------------------------------------------------------------------ the teacher

/** Whole minutes for one record (decided 2026-12-14: rounded per record, as 051 does); 0 without times. */
export function wholeMinutes(minutes: number | null): number {
  return minutes === null ? 0 : Math.round(minutes);
}

const later = (a: string | null, b: string | null) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : a < b ? -1 : 1);

/** A clock time as `HH:MM:SS`, as 051 freezes Postgres `time` values (`09:35` from a form becomes `09:35:00`). */
function clock(value: string | null): string | null {
  if (!value) return null;
  return /^\d{2}:\d{2}$/.test(value) ? `${value}:00` : value;
}

/**
 * What send_pd_credit_request() would freeze for one cycle: `rows` are the teacher's rows of that cycle, `requests`
 * all of the teacher's requests. In 051's order (visit date, debrief date, missing last; then the record's id,
 * compared as plain strings, as `collate "C"`).
 */
export function reviewRecords(rows: readonly LearningRow[], requests: readonly CreditRequest[]): CreditRecord[] {
  const taken = new Set<string>();
  for (const q of requests) {
    if (q.status === "sent" || q.status === "approved") for (const r of q.records) taken.add(r.log_id);
  }
  return rows
    .filter((r) => r.creditable && !taken.has(r.logId) && wholeMinutes(r.minutes) > 0)
    .map(
      (r): CreditRecord => ({
        log_id: r.logId,
        role: r.role,
        partner_id: r.partnerId,
        partner_name: r.partner,
        visit_date: r.visit?.date ?? null,
        visit_start: clock(r.visit?.start ?? null),
        visit_end: clock(r.visit?.end ?? null),
        debrief_date: r.debrief?.date ?? null,
        debrief_start: clock(r.debrief?.start ?? null),
        debrief_end: clock(r.debrief?.end ?? null),
        minutes: wholeMinutes(r.minutes),
      })
    )
    .sort(
      (a, b) =>
        later(a.visit_date, b.visit_date) ||
        later(a.debrief_date, b.debrief_date) ||
        (a.log_id < b.log_id ? -1 : a.log_id > b.log_id ? 1 : 0)
    );
}

export const sumMinutes = (records: readonly { minutes: number }[]) => records.reduce((s, r) => s + r.minutes, 0);

export type CycleCreditState =
  | { kind: "running" }
  | { kind: "no-hours" }
  | { kind: "not-sent" }
  | { kind: "sent"; request: CreditRequest }
  | { kind: "approved"; request: CreditRequest }
  | { kind: "returned"; request: CreditRequest };

export type CycleCredit = {
  cycleId: string;
  cycleName: string;
  schoolYear: string | null;
  endsAt: string | null;
  /** The teacher's submitted records of the cycle, and their whole minutes. */
  records: number;
  minutes: number;
  state: CycleCreditState;
  /** What a send would freeze now (empty when there is nothing new). */
  review: CreditRecord[];
  /** Whether "Review and send" is offered: ended, nothing sent, something new. */
  canSend: boolean;
  /** The chip's words. */
  chip: string;
  /** The chip's colour class: "todo" (orange), "done" (teal), "wait" (grey). */
  tone: "todo" | "done" | "wait";
  /** The status line, or null. */
  line: string | null;
};

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** "1 record" / "3 records". */
export function recordsLabel(n: number): string {
  return `${n} ${plural(n, "record", "records")}`;
}

/** "75 minutes (1.3 hours)". */
export function minutesAndHours(minutes: number): string {
  const h = formatHours(minutes);
  return `${minutes} ${plural(minutes, "minute", "minutes")} (${h} ${h === "1" ? "hour" : "hours"})`;
}

/**
 * Each cycle the teacher has submitted records in, newest first (cyclesNewestFirst), with its PD credit status.
 * `today` is the real UTC date (`YYYY-MM-DD`), as the database's current_date; `schoolId` only picks how dates
 * are shown (`creditDay`).
 */
export function creditByCycle(input: {
  rows: readonly LearningRow[];
  cycles: readonly { id: string; name: string | null; status: string | null; starts_at: string | null; ends_at: string | null }[];
  requests: readonly CreditRequest[];
  today: string;
  schoolId: string | null;
}): CycleCredit[] {
  const { rows, requests, today, schoolId } = input;
  const withRows = input.cycles.filter((c) => rows.some((r) => r.cycleId === c.id));
  const ordered = cyclesNewestFirst(withRows.map((c) => ({ ...c, status: c.status ?? null })));
  return ordered.map((c) => {
    const mine = rows.filter((r) => r.cycleId === c.id);
    const theirs = requests.filter((q) => q.cycle_id === c.id);
    const name = c.name ?? "This cycle";
    const minutes = mine.reduce((s, r) => s + wholeMinutes(r.minutes), 0);
    const review = reviewRecords(mine, requests);
    const ended = cycleHasEnded(c, today);
    const sent = theirs.find((q) => q.status === "sent") ?? null;
    const decided = theirs
      .filter((q) => q.status !== "sent")
      .sort((a, b) => ((a.decided_at ?? "") < (b.decided_at ?? "") ? 1 : (a.decided_at ?? "") > (b.decided_at ?? "") ? -1 : 0))[0] ?? null;

    let state: CycleCreditState;
    let chip: string;
    let tone: CycleCredit["tone"];
    let line: string | null;
    if (sent) {
      state = { kind: "sent", request: sent };
      chip = `Sent ${showCreditDay(sent.sent_at, schoolId)}`;
      tone = "wait";
      line = `Sent to your school lead on ${showCreditDate(sent.sent_at, schoolId)}. Waiting for a decision.`;
    } else if (!ended) {
      state = { kind: "running" };
      chip = "Cycle still running";
      tone = "wait";
      const end = showCycleDate(c.ends_at);
      line = end ? `${name} ends ${end}. You can send its hours once it has ended.` : null;
    } else if (decided?.status === "returned") {
      state = { kind: "returned", request: decided };
      chip = "Returned";
      tone = "todo";
      line = `Returned by ${decided.decided_by_name ?? "your school lead"} on ${showCreditDate(decided.decided_at, schoolId)}:`;
    } else if (decided?.status === "approved") {
      state = { kind: "approved", request: decided };
      chip = "Approved";
      tone = "done";
      const more = review.length
        ? ` ${recordsLabel(review.length).replace(/^(\d+) /, "$1 more ")}, ${sumMinutes(review)} minutes, not sent yet.`
        : "";
      line = `Approved by ${decided.decided_by_name ?? "your school lead"} on ${showCreditDate(decided.decided_at, schoolId)}.${more}`;
    } else if (review.length === 0) {
      state = { kind: "no-hours" };
      chip = "No hours to send";
      tone = "wait";
      line = "These records have no times, so there are no minutes to send.";
    } else {
      state = { kind: "not-sent" };
      chip = "Not sent";
      tone = "todo";
      line = `${name} has ended. Send your hours to your school lead when you’re ready.`;
    }
    return {
      cycleId: c.id,
      cycleName: name,
      schoolYear: mine[0]?.schoolYear ?? null,
      endsAt: c.ends_at,
      records: mine.length,
      minutes,
      state,
      review,
      canSend: ended && !sent && review.length > 0,
      chip,
      tone,
      line,
    };
  });
}

/** "Your school lead, Imani Ellis, will see exactly this:" (or leads, or none named). */
export function leadsSentence(leads: readonly string[]): string {
  if (leads.length === 0) return "Your school lead will see exactly this:";
  if (leads.length === 1) return `Your school lead, ${leads[0]}, will see exactly this:`;
  return `Your school leads, ${joinAnd(leads)}, will see exactly this:`;
}

function joinAnd(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * P19: "Your lead will also see that Grace Clark hosted you this cycle." Each partner once, by role (a partner
 * you visited hosted you; one you hosted visited you), in the records' order. Null with no records.
 */
export function partnersSentence(records: readonly CreditRecord[]): string | null {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const r of records) {
    const key = `${r.role}:${r.partner_id ?? r.partner_name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    parts.push(`${r.partner_name} ${r.role === "visited" ? "hosted" : "visited"} you`);
  }
  return parts.length ? `Your lead will also see that ${joinAnd(parts)} this cycle.` : null;
}

/** The message a refusal of one of 051's functions is shown with; the database's own words when it has them. */
export function creditErrorMessage(error: { code?: string; message?: string } | null | undefined): string {
  if (!error) return "Something went wrong. Try again.";
  if (error.code === "PGRST202" || error.code === "PGRST205" || error.code === "42P01" || error.code === "42883") {
    return "PD credit requests aren’t set up on this site yet.";
  }
  if (["42501", "22023", "23505"].includes(error.code ?? "") && error.message) return error.message;
  return `Couldn’t save that: ${error.message ?? "unknown error"}`;
}

// ------------------------------------------------------------------------------------------------ the lead

export type LeadCreditView = {
  /** Sent requests, oldest first. */
  waiting: CreditRequest[];
  /** Approved and returned requests, newest decision first. */
  decided: CreditRequest[];
};

export function leadCreditView(requests: readonly CreditRequest[]): LeadCreditView {
  const by = (k: "sent_at" | "decided_at", dir: 1 | -1) => (a: CreditRequest, b: CreditRequest) => {
    const x = a[k] ?? "";
    const y = b[k] ?? "";
    return (x < y ? -1 : x > y ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0) * dir;
  };
  return {
    waiting: requests.filter((q) => q.status === "sent").sort(by("sent_at", 1)),
    decided: requests.filter((q) => q.status !== "sent").sort(by("decided_at", -1)),
  };
}

/** Tile 3's "Needs you": "2 credit requests"; null with none. */
export function creditNeeds(waiting: number): string | null {
  return waiting > 0 ? `${waiting} credit ${plural(waiting, "request", "requests")}` : null;
}

/** "Fall 2025 · 3 records · 150 min (2.5 h)". */
export function requestSummary(q: CreditRequest): string {
  return `${q.cycle_name} · ${recordsLabel(q.records.length)} · ${q.minutes} min (${formatHours(q.minutes)} h)`;
}

/** The first word of a frozen name ("Grace" from "Grace Clark"). */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name;
}
