/**
 * A teacher's professional learning record (requirements H2-H4; task 43), built from the records they are part
 * of and their times (task 42, script 043), and the lead's totals as professional_learning_totals() returns them.
 *
 * A record, not a certificate: it claims no credit and names no sponsor. It never carries a record's text, only
 * who, when and how long. Minutes follow H5 (creditedMinutes): the visitor gets the visit and the debrief, the
 * host the debrief only.
 *
 * Pure: no DB, no DOM, so `npm test` covers it. The page, the print view and the dashboard card read the rows on
 * the session client and pass them in.
 */

import { creditedMinutes, hasTimes, hoursFromMinutes, type ActivityTimes } from "./activity-time.ts";
import { csvField } from "./report/csv.ts";

export type LearningCycle = {
  id: string;
  name: string | null;
  academic_year: string | null;
  starts_at: string | null;
};

export type LearningLog = {
  id: string;
  cycle_id: string | null;
  host_id: string | null;
  visitor_id: string | null;
  status: string | null;
  submitted_at: string | null;
  /** The record's pairing, when read (task 48 checks it is approved before counting it for PD credit). */
  pairing_id?: string | null;
};

type Part = { date: string; start: string | null; end: string | null };

export type LearningRow = {
  logId: string;
  /** The visit's date, else the debrief's, else the day it was submitted (UTC), as YYYY-MM-DD; null if none. */
  date: string | null;
  cycleId: string | null;
  cycleName: string;
  /** The record's cycle's school year ("2025-26"), never the record's own date. */
  schoolYear: string | null;
  role: "hosted" | "visited";
  /** The other person's profile id, or null. */
  partnerId: string | null;
  partner: string;
  visit: Part | null;
  debrief: Part | null;
  /** Minutes credited to the reader by H5; null when the record has no times. */
  minutes: number | null;
  /**
   * Whether a PD credit request may include it (task 48, H7): its pairing is approved. True when the caller passed
   * no set of approved pairings (the record page's own figures don't depend on it).
   */
  creditable: boolean;
};

/**
 * A cycle's school year: its `academic_year` ("2025-26") when set, else from its start date, a school year
 * running August to July (2025-09-01 is 2025-26, 2026-03-01 is 2025-26, 2026-08-01 is 2026-27). Null when
 * neither is there.
 */
export function schoolYear(cycle: Pick<LearningCycle, "academic_year" | "starts_at"> | null | undefined): string | null {
  if (!cycle) return null;
  const given = cycle.academic_year?.trim();
  if (given) return given;
  const m = /^(\d{4})-(\d{2})-\d{2}/.exec(cycle.starts_at ?? "");
  if (!m) return null;
  const year = Number(m[1]);
  const first = Number(m[2]) >= 8 ? year : year - 1;
  return `${first}-${String((first + 1) % 100).padStart(2, "0")}`;
}

/** The UTC date of a timestamp, as YYYY-MM-DD, or null. */
function utcDate(value: string | null): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

/**
 * The reader's record: each submitted record they hosted or visited, oldest first (then by id, so the order
 * never depends on the input's). Drafts and records the reader is not part of are left out.
 */
export function learningRows(
  meId: string,
  logs: readonly LearningLog[],
  timesByLog: ReadonlyMap<string, ActivityTimes>,
  cycles: readonly LearningCycle[],
  names: ReadonlyMap<string, string>,
  approvedPairings: ReadonlySet<string> | null = null
): LearningRow[] {
  const cycleById = new Map(cycles.map((c) => [c.id, c]));
  const rows: LearningRow[] = [];
  for (const l of logs) {
    if (l.status !== "submitted") continue;
    const role = l.visitor_id === meId ? "visited" : l.host_id === meId ? "hosted" : null;
    if (!role) continue;
    const cycle = l.cycle_id ? cycleById.get(l.cycle_id) : undefined;
    const raw = timesByLog.get(l.id);
    const times = raw && hasTimes(raw) ? raw : null;
    const visit = times?.visit_date ? { date: times.visit_date, start: times.visit_start, end: times.visit_end } : null;
    const debrief = times?.debrief_date
      ? { date: times.debrief_date, start: times.debrief_start, end: times.debrief_end }
      : null;
    const partnerId = role === "visited" ? l.host_id : l.visitor_id;
    rows.push({
      logId: l.id,
      date: visit?.date ?? debrief?.date ?? utcDate(l.submitted_at),
      cycleId: l.cycle_id,
      cycleName: cycle?.name ?? "Unknown cycle",
      schoolYear: schoolYear(cycle),
      role,
      partnerId: partnerId ?? null,
      partner: (partnerId && names.get(partnerId)) || "A colleague",
      visit,
      debrief,
      minutes: creditedMinutes(times, role === "visited" ? "visitor" : "host"),
      creditable: approvedPairings === null || Boolean(l.pairing_id && approvedPairings.has(l.pairing_id)),
    });
  }
  return rows.sort((a, b) =>
    a.date === b.date
      ? a.logId < b.logId ? -1 : a.logId > b.logId ? 1 : 0
      : a.date === null ? 1 : b.date === null ? -1 : a.date < b.date ? -1 : 1
  );
}

export type CycleTotal = { cycleId: string | null; cycleName: string; records: number; minutes: number };
export type YearTotal = { schoolYear: string | null; records: number; minutes: number; cycles: CycleTotal[] };

/**
 * Totals per school year, newest year first (no year last), each with its cycles in the order their first
 * record appears. `minutes` adds the minutes of records with times; `records` counts every record.
 */
export function totalsByYear(rows: readonly LearningRow[]): YearTotal[] {
  const years = new Map<string | null, YearTotal>();
  for (const r of rows) {
    let year = years.get(r.schoolYear);
    if (!year) {
      year = { schoolYear: r.schoolYear, records: 0, minutes: 0, cycles: [] };
      years.set(r.schoolYear, year);
    }
    let cycle = year.cycles.find((c) => c.cycleId === r.cycleId);
    if (!cycle) {
      cycle = { cycleId: r.cycleId, cycleName: r.cycleName, records: 0, minutes: 0 };
      year.cycles.push(cycle);
    }
    year.records += 1;
    cycle.records += 1;
    year.minutes += r.minutes ?? 0;
    cycle.minutes += r.minutes ?? 0;
  }
  return [...years.values()].sort((a, b) =>
    a.schoolYear === b.schoolYear ? 0 : a.schoolYear === null ? 1 : b.schoolYear === null ? -1 : a.schoolYear < b.schoolYear ? 1 : -1
  );
}

/** The minutes credited in one school year (the dashboard card's figure); 0 when there are none. */
export function minutesInYear(rows: readonly LearningRow[], year: string | null): number {
  if (!year) return 0;
  return rows.reduce((sum, r) => sum + (r.schoolYear === year ? r.minutes ?? 0 : 0), 0);
}

/** "1.3 hours", "1 hour", "0 hours". */
export function hoursLabel(minutes: number): string {
  const h = hoursFromMinutes(minutes);
  const shown = Number.isInteger(h) ? String(h) : h.toFixed(1);
  return `${shown} ${h === 1 ? "hour" : "hours"}`;
}

const EOL = "\r\n";

function line(fields: (string | number | null)[]): string {
  return fields.map((f) => (f === null ? "" : typeof f === "number" ? String(f) : csvField(f))).join(",");
}

/**
 * The record as CSV (H2), with the conventions of src/lib/report/csv.ts: RFC 4180 quoting, CRLF line ends, a `'`
 * before a text field starting with `=`, `+`, `-` or `@`. Three sections, separated by a blank row: who it is
 * for; one row per record (dates YYYY-MM-DD, clock times HH:MM, minutes); totals per school year and cycle. No
 * record text. The byte order mark is added to the downloaded file only (csvFileText).
 */
export function learningCsv(meta: { teacher: string; school: string }, rows: readonly LearningRow[]): string {
  const out: string[] = [];
  out.push(line(["Professional learning record"]));
  out.push(line(["Teacher", meta.teacher]));
  out.push(line(["School", meta.school]));
  out.push("");
  out.push(
    line([
      "Date", "Cycle", "School year", "Role", "With",
      "Visit date", "Visit start", "Visit end", "Debrief date", "Debrief start", "Debrief end", "Minutes",
    ])
  );
  const clock = (v: string | null | undefined) => (v ? v.slice(0, 5) : null);
  for (const r of rows) {
    out.push(
      line([
        r.date, r.cycleName, r.schoolYear, r.role === "hosted" ? "Hosted" : "Visited", r.partner,
        r.visit?.date ?? null, clock(r.visit?.start), clock(r.visit?.end),
        r.debrief?.date ?? null, clock(r.debrief?.start), clock(r.debrief?.end),
        r.minutes,
      ])
    );
  }
  out.push("");
  out.push(line(["School year", "Cycle", "Records", "Minutes", "Hours"]));
  for (const y of totalsByYear(rows)) {
    for (const c of y.cycles) out.push(line([y.schoolYear, c.cycleName, c.records, c.minutes, hoursFromMinutes(c.minutes)]));
    out.push(line([y.schoolYear, "All cycles", y.records, y.minutes, hoursFromMinutes(y.minutes)]));
  }
  return out.join(EOL) + EOL;
}

export function learningCsvFilename(today: string): string {
  return `professional-learning-record-${today}.csv`;
}

export type LearningTotals = {
  records: number;
  withTimes: number | null;
  hours: number | null;
  teachers: number | null;
};

/**
 * professional_learning_totals()'s jsonb (script 043) for /admin, or null when it isn't that shape. `records` is
 * always a number; the others are a number or null (hidden under 5, P1).
 */
export function parseLearningTotals(raw: unknown): LearningTotals | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const records = num(r.records);
  if (records === null) return null;
  for (const k of ["with_times", "hours", "teachers"]) {
    if (r[k] !== null && num(r[k]) === null) return null;
  }
  return { records, withTimes: num(r.with_times), hours: num(r.hours), teachers: num(r.teachers) };
}
