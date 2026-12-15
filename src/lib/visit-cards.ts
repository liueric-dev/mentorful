/**
 * The teacher dashboard's visit cards (requirement T7, task 46): one card per visit of the school's current
 * cycle, "You visit" first, then "You host", each with its two steps (the visit, then its debrief), the times note
 * and what the reader can do next. An empty role (no approved pairing that way round) shows the pairing request
 * waiting or refused there, and whether the request form is offered (C3).
 *
 * Worked out from what the teacher can already read: their own pairings (any status), the records of those
 * pairings (011: drafts too) and those records' times (043). Nothing is stored.
 *
 * The rules (decided 2026-12-14):
 * - A visit is done when its pairing has a submitted record, whoever wrote it (C5's hosted / visited rule). The
 *   count is "done of total", total = the reader's approved pairings in the cycle.
 * - The Visit step ticks when any record of the pairing has a visit date, or a submitted record exists; its date is
 *   the earliest visit date. So a draft with times can tick the step while the count waits for the submit.
 * - The Debrief step: the earliest submitted record (its debrief date, submit time and author), else the earliest
 *   draft (its author and debrief date), else nothing.
 * - Times matter for PD hours (H5) and only a draft's author can write them. A draft with no times at all says so
 *   (`add-times` when the reader wrote it, `partner-adds-times` when the partner did); a submitted record with none
 *   says it adds no hours (`no-times`).
 * - A cycle has ended by its dates (C13, `cycleHasEnded`).
 *
 * Pure (the imports are pure too), so `npm test` loads it directly.
 */

import { cycleHasEnded, isDate } from "./cycles.ts";
import { hasTimes } from "./activity-time.ts";

export type VcCycle = {
  id: string;
  name: string;
  status: string | null;
  starts_at: string | null;
  ends_at: string | null;
};

export type VcPairing = {
  id: string;
  cycle_id: string | null;
  host_id: string | null;
  visitor_id: string | null;
  status: string | null;
  domain: string | null;
  requested_by: string | null;
  created_at: string | null;
};

export type VcLog = {
  id: string;
  pairing_id: string | null;
  status: string | null;
  logged_by: string | null;
  submitted_at: string | null;
  created_at: string | null;
};

export type VcTimes = { visit_date: string | null; debrief_date: string | null };

export type VisitRole = "visit" | "host";
export type Author = "me" | "partner";

export type DebriefStep =
  | { kind: "none" }
  | { kind: "draft"; author: Author; date: string | null }
  | { kind: "submitted"; author: Author; date: string | null; submittedAt: string | null };

export type TimesNote = "add-times" | "partner-adds-times" | "no-times" | null;

/** "Log this visit", "Read the debrief" (the record's journal entry), "Open your draft" (the reader's own draft). */
export type CardAction = { kind: "log" } | { kind: "read"; logId: string } | { kind: "draft"; logId: string };

export type VisitCard = {
  role: VisitRole;
  pairingId: string;
  partnerId: string;
  domain: string | null;
  /** The pairing has a submitted record: the visit counts as done. */
  done: boolean;
  visit: { done: boolean; date: string | null };
  debrief: DebriefStep;
  timesNote: TimesNote;
  actions: CardAction[];
};

export type RequestState =
  | { kind: "none" }
  | { kind: "pending"; partnerId: string | null; askedBy: Author | null }
  | { kind: "rejected"; partnerId: string | null };

/**
 * Whether an empty role offers the request form, and if not, why: a request is already waiting; the card's cycle
 * has ended; the school has no active cycle; or requests go into another active cycle than the cards' (two
 * active).
 */
export type FormState = "offered" | "pending" | "no-active-cycle" | "ended" | "other-cycle";

export type EmptyRole = { role: VisitRole; request: RequestState; form: FormState };

export type VisitSection = {
  count: { done: number; total: number };
  ended: boolean;
  cards: VisitCard[];
  empty: EmptyRole[];
};

const ROLES: VisitRole[] = ["visit", "host"];

/** Ascending, a missing value last. */
function asc(a: string | null | undefined, b: string | null | undefined): number {
  if (a === b) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return a < b ? -1 : 1;
}

function earliest(values: (string | null | undefined)[]): string | null {
  return values.filter((v): v is string => Boolean(v)).sort()[0] ?? null;
}

function roleOf(p: VcPairing, meId: string): VisitRole | null {
  if (p.visitor_id === meId) return "visit";
  if (p.host_id === meId) return "host";
  return null;
}

function partnerOf(p: VcPairing, meId: string): string | null {
  return (p.host_id === meId ? p.visitor_id : p.host_id) ?? null;
}

function card(
  p: VcPairing,
  role: VisitRole,
  meId: string,
  logs: readonly VcLog[],
  timesByLog: ReadonlyMap<string, VcTimes>
): VisitCard {
  const partnerId = partnerOf(p, meId) ?? "";
  const mine = logs.filter((l) => l.pairing_id === p.id);
  const times = (l: VcLog) => timesByLog.get(l.id) ?? null;
  const author = (l: VcLog): Author => (l.logged_by === meId ? "me" : "partner");

  const submitted = mine
    .filter((l) => l.status === "submitted")
    .sort((a, b) => asc(a.submitted_at, b.submitted_at) || asc(a.created_at, b.created_at) || asc(a.id, b.id));
  const drafts = mine
    .filter((l) => l.status === "draft")
    .sort((a, b) => asc(a.created_at, b.created_at) || asc(a.id, b.id));

  const visitDate = earliest(mine.map((l) => times(l)?.visit_date));
  const done = submitted.length > 0;

  let debrief: DebriefStep = { kind: "none" };
  if (submitted.length > 0) {
    const first = submitted[0];
    debrief = {
      kind: "submitted",
      author: author(first),
      date: times(first)?.debrief_date ?? null,
      submittedAt: first.submitted_at,
    };
  } else if (drafts.length > 0) {
    const ownFirst = drafts.find((l) => l.logged_by === meId) ?? drafts[0];
    debrief = { kind: "draft", author: author(ownFirst), date: times(ownFirst)?.debrief_date ?? null };
  }

  let timesNote: TimesNote = null;
  if (submitted.length > 0) {
    if (!hasTimes(times(submitted[0]))) timesNote = "no-times";
  } else if (drafts.some((l) => l.logged_by === meId && !hasTimes(times(l)))) {
    timesNote = "add-times";
  } else if (drafts.some((l) => l.logged_by !== meId && !hasTimes(times(l)))) {
    timesNote = "partner-adds-times";
  }

  const actions: CardAction[] = [];
  if (mine.length === 0) actions.push({ kind: "log" });
  if (submitted.length > 0) actions.push({ kind: "read", logId: submitted[0].id });
  const ownDraft = drafts.find((l) => l.logged_by === meId);
  if (ownDraft) actions.push({ kind: "draft", logId: ownDraft.id });

  return {
    role,
    pairingId: p.id,
    partnerId,
    domain: p.domain,
    done,
    visit: { done: visitDate !== null || done, date: visitDate },
    debrief,
    timesNote,
    actions,
  };
}

/**
 * The visit section for the reader in `cycle` (the school's current cycle, `pickCurrentCycle`). `activeCycleId`
 * is where a request would go (`requestCycle`, C14), or null; `today` is a UTC `YYYY-MM-DD`. Only `cycle`'s
 * pairings count: approved ones are cards; pending and rejected ones only fill an empty role (the pending one,
 * else the newest).
 */
export function visitSection(input: {
  meId: string;
  cycle: VcCycle;
  activeCycleId: string | null;
  today: string;
  pairings: readonly VcPairing[];
  logs: readonly VcLog[];
  timesByLog: ReadonlyMap<string, VcTimes>;
}): VisitSection {
  const { meId, cycle, activeCycleId, today, pairings, logs, timesByLog } = input;
  const ended = cycleHasEnded(cycle, today);
  const inCycle = pairings.filter((p) => p.cycle_id === cycle.id && roleOf(p, meId) !== null);
  const byAge = (a: VcPairing, b: VcPairing) => asc(a.created_at, b.created_at) || asc(a.id, b.id);

  const cards: VisitCard[] = [];
  const empty: EmptyRole[] = [];
  for (const role of ROLES) {
    const approved = inCycle.filter((p) => p.status === "approved" && roleOf(p, meId) === role).sort(byAge);
    if (approved.length > 0) {
      for (const p of approved) cards.push(card(p, role, meId, logs, timesByLog));
      continue;
    }

    const newestFirst = (a: VcPairing, b: VcPairing) => -byAge(a, b);
    const pending = inCycle.filter((p) => p.status === "pending" && roleOf(p, meId) === role).sort(newestFirst);
    const rejected = inCycle.filter((p) => p.status === "rejected" && roleOf(p, meId) === role).sort(newestFirst);
    let request: RequestState = { kind: "none" };
    if (pending.length > 0) {
      const p = pending[0];
      const partnerId = partnerOf(p, meId);
      const askedBy: Author | null =
        p.requested_by === meId ? "me" : p.requested_by && p.requested_by === partnerId ? "partner" : null;
      request = { kind: "pending", partnerId, askedBy };
    } else if (rejected.length > 0) {
      request = { kind: "rejected", partnerId: partnerOf(rejected[0], meId) };
    }

    let form: FormState;
    if (request.kind === "pending") form = "pending";
    else if (ended) form = "ended";
    else if (activeCycleId === null) form = "no-active-cycle";
    else if (activeCycleId !== cycle.id) form = "other-cycle";
    else form = "offered";

    empty.push({ role, request, form });
  }

  return {
    count: { done: cards.filter((c) => c.done).length, total: cards.length },
    ended,
    cards,
    empty,
  };
}

// ------------------------------------------------------------------ words and dates

const MONTH_DAY: Intl.DateTimeFormatOptions = { timeZone: "UTC", month: "short", day: "numeric" };

/** "Oct 16" for a `YYYY-MM-DD`, read as the date it says (UTC); null for anything else. */
export function shortDate(value: string | null | undefined): string | null {
  if (!value || !isDate(value)) return null;
  return new Date(`${value}T00:00:00Z`).toLocaleDateString("en-US", MONTH_DAY);
}

/** "Oct 21" for a timestamp, as its UTC date (as the rest of the app); null when it isn't one. */
export function shortDateOfTimestamp(value: string | null | undefined): string | null {
  if (!value) return null;
  const t = Date.parse(value);
  if (Number.isNaN(t)) return null;
  return new Date(t).toLocaleDateString("en-US", MONTH_DAY);
}

/**
 * A cycle's dates: "Sep 1 – Dec 20, 2025" (`withYear`) or "Sep 1 – Dec 20"; both years when they differ
 * ("Sep 1, 2025 – Jan 9, 2026"). Null unless both dates are real.
 */
export function dateSpan(start: string | null, end: string | null, withYear = true): string | null {
  const s = shortDate(start);
  const e = shortDate(end);
  if (!s || !e || !start || !end) return null;
  const ys = start.slice(0, 4);
  const ye = end.slice(0, 4);
  if (ys !== ye) return `${s}, ${ys} – ${e}, ${ye}`;
  return withYear ? `${s} – ${e}, ${ye}` : `${s} – ${e}`;
}

/** The page header's cycle line: "Fall 2025 runs Sep 1 – Dec 20, 2025", "ran" once it has ended. */
export function cycleLine(cycle: VcCycle, ended: boolean): string {
  const span = dateSpan(cycle.starts_at, cycle.ends_at);
  return span ? `${cycle.name} ${ended ? "ran" : "runs"} ${span}` : cycle.name;
}

/**
 * The section heading: "Fall 2025 · 1 of 2 visits done"; "Fall 2025 ended Dec 20 · 1 of 2 visits done" once it
 * has ended; "… · no visits yet" with no approved pairing in the cycle.
 */
export function visitsHeading(cycle: VcCycle, section: Pick<VisitSection, "count" | "ended">): string {
  const end = shortDate(cycle.ends_at);
  const name = section.ended ? (end ? `${cycle.name} ended ${end}` : `${cycle.name} has ended`) : cycle.name;
  const { done, total } = section.count;
  if (total === 0) return `${name} · no visits yet`;
  return `${name} · ${done} of ${total} ${total === 1 ? "visit" : "visits"} done`;
}

/** The times notes (shared by the cards and the log form's warning). */
export function addTimesNote(partnerFirst: string): string {
  return `Add the visit and debrief times before you submit. Without them this visit adds no PD hours, for you or for ${partnerFirst}.`;
}

export function partnerAddsTimesNote(partnerFirst: string): string {
  return `Only ${partnerFirst} can add the times, and only until they submit.`;
}

export const NO_TIMES_NOTE = "No times were logged, so this visit adds no PD hours.";

export const EITHER_CAN_LOG = "Either of you can log it after the visit.";

/** An empty role's line: "You don't visit anyone in Fall 2025 yet." */
export function emptyRoleLine(role: VisitRole, cycleName: string): string {
  return role === "visit"
    ? `You don't visit anyone in ${cycleName} yet.`
    : `Nobody visits your classroom in ${cycleName} yet.`;
}

/** The pending request's line: "Waiting for your school lead · you asked" or "· Jack asked". */
export function pendingLine(askedBy: Author | null, partnerFirst: string): string {
  if (askedBy === "me") return "Waiting for your school lead · you asked";
  if (askedBy === "partner") return `Waiting for your school lead · ${partnerFirst} asked`;
  return "Waiting for your school lead";
}

export const REJECTED_LINE = "Not approved";

/** The button that opens the request form on an empty card. */
export function askLabel(role: VisitRole): string {
  return role === "visit" ? "Ask to visit a colleague" : "Ask a colleague to visit you";
}
