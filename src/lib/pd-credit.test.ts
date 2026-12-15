import { test } from "node:test";
import assert from "node:assert/strict";
import type { ActivityTimes } from "./activity-time.ts";
import { DEMO_SCHOOL_ID } from "./demo.ts";
import { learningRows, type LearningCycle, type LearningLog } from "./learning-record.ts";
import {
  CREDIT_PROMISE,
  creditByCycle,
  creditDay,
  creditErrorMessage,
  creditNeeds,
  firstName,
  leadCreditView,
  leadsSentence,
  minutesAndHours,
  parseCreditRequest,
  parseCreditRequests,
  partnersSentence,
  requestSummary,
  reviewRecords,
  showCreditDate,
  wholeMinutes,
  type CreditRequest,
} from "./pd-credit.ts";

// The demo's three teachers, as the throwaway database built from the scripts reads them (scripts/local-db.sh,
// 2026-12-14): their submitted records, pairings and times (043's demo times). 051 freezes exactly what
// reviewRecords() gives here; scripts/051_verify.sql and 051's own end-state check pin the same records.
const PRIYA = "d3300000-0000-4000-8000-000000000002";
const GRACE = "580d4475-12d0-5e91-9c65-2a622a314b71";
const LIAM = "ec258a02-f6a6-581e-a3d0-c6e5fbbea5cc";
const FALL24 = "d3300000-0041-4000-8000-000000000001";
const SPRING25 = "d3300000-0041-4000-8000-000000000002";
const FALL25 = "16ddcc27-4ccf-5879-8ede-2d13f22376a1";

const names = new Map([
  [PRIYA, "Priya Shah"],
  [GRACE, "Grace Clark"],
  [LIAM, "Liam Rivera"],
  ["owen", "Owen Perez"],
  ["wyatt", "Wyatt Lewis"],
  ["hannah", "Hannah King"],
  ["ethan", "Ethan Johnson"],
  ["daniel", "Daniel Roberts"],
  ["mia", "Mia Kim"],
  ["ava", "Ava Patel"],
  ["nora", "Nora Green"],
]);

const cycles: (LearningCycle & { status: string | null; ends_at: string | null })[] = [
  { id: FALL24, name: "Fall 2024", academic_year: "2024-25", starts_at: "2024-09-03", ends_at: "2024-12-20", status: "complete" },
  { id: SPRING25, name: "Spring 2025", academic_year: "2024-25", starts_at: "2025-01-21", ends_at: "2025-05-30", status: "complete" },
  { id: FALL25, name: "Fall 2025", academic_year: "2025-26", starts_at: "2025-09-01", ends_at: "2025-12-20", status: "active" },
];

type Rec = [id: string, cycle: string, host: string, visitor: string, visit: string, debrief: string];
// [log id, cycle, host, visitor, "date start-end" of the visit, of the debrief]
const RECORDS: Rec[] = [
  ["d3300000-0041-4000-8000-000000011002", FALL24, "hannah", PRIYA, "2024-09-24 11:45-12:25", "2024-09-27 10:25-10:50"],
  ["d3300000-0041-4000-8000-000000012001", SPRING25, PRIYA, "ethan", "2025-02-12 12:10-12:50", "2025-02-12 13:30-13:55"],
  ["d3300000-0000-4000-8000-000000000201", FALL25, GRACE, PRIYA, "2025-10-16 09:35-10:15", "2025-10-17 09:40-10:15"],
  ["7b519422-031e-5ef3-bb08-d965fd68672a", FALL25, "owen", GRACE, "2025-10-14 13:05-13:45", "2025-10-14 16:00-16:30"],
  ["e46ff5ea-9a91-5731-a6bf-68e5e0f7440e", FALL25, GRACE, "wyatt", "2025-12-11 12:10-12:50", "2025-12-15 08:25-09:10"],
  ["d3300000-0041-4000-8000-000000012019", SPRING25, GRACE, "daniel", "2025-02-28 13:50-14:40", "2025-03-05 12:45-13:10"],
  ["46b27adc-553b-52c2-b870-5455ac54e7b6", FALL25, LIAM, "mia", "2025-10-03 09:25-10:20", "2025-10-10 10:25-11:05"],
  ["65737eea-f445-5af1-b66d-796e5ada0150", FALL25, "ava", LIAM, "2025-12-10 11:50-12:45", "2025-12-16 14:45-15:30"],
  ["d3300000-0041-4000-8000-000000012015", SPRING25, LIAM, "nora", "2025-03-12 11:50-12:30", "2025-03-12 13:05-13:35"],
];

function part(s: string): [string, string, string] {
  const [date, span] = s.split(" ");
  const [start, end] = span.split("-");
  // As the API returns Postgres `time`.
  return [date, `${start}:00`, `${end}:00`];
}

function rowsOf(me: string, only?: (r: Rec) => boolean) {
  const recs = RECORDS.filter((r) => (r[2] === me || r[3] === me) && (!only || only(r)));
  const logs: LearningLog[] = recs.map(([id, cycle, host, visitor]) => ({
    id,
    cycle_id: cycle,
    host_id: host,
    visitor_id: visitor,
    status: "submitted",
    submitted_at: "2025-12-01T16:00:00Z",
    pairing_id: `pair-${id}`,
  }));
  const times = new Map<string, ActivityTimes>(
    recs.map(([id, , , , v, d]) => {
      const [vd, vs, ve] = part(v);
      const [dd, ds, de] = part(d);
      return [id, { visit_date: vd, visit_start: vs, visit_end: ve, debrief_date: dd, debrief_start: ds, debrief_end: de }];
    })
  );
  return learningRows(me, logs, times, cycles, names, new Set(logs.map((l) => l.pairing_id as string)));
}

const short = (recs: { role: string; partner_name: string; minutes: number }[]) =>
  recs.map((r) => `${r.role} ${r.partner_name} ${r.minutes}`).join(", ");

function request(over: Partial<CreditRequest> & Pick<CreditRequest, "id" | "cycle_id" | "status">): CreditRequest {
  return {
    teacher_id: PRIYA,
    sent_at: "2025-12-21T16:00:00Z",
    cycle_name: "Fall 2025",
    academic_year: "2025-26",
    teacher_name: "Priya Shah",
    department: "Science",
    minutes: 0,
    records: [],
    decided_by_name: null,
    decided_at: null,
    note: null,
    ...over,
  };
}

test("reviewRecords agrees with 051 on the demo: Grace's 150 and Liam's 140 over Fall 2025, Priya's 65 and 75", () => {
  const fall = (me: string) => reviewRecords(rowsOf(me, (r) => r[1] === FALL25), []);
  assert.equal(short(fall(GRACE)), "visited Owen Perez 70, hosted Priya Shah 35, hosted Wyatt Lewis 45");
  assert.equal(short(fall(LIAM)), "hosted Mia Kim 40, visited Ava Patel 100");
  assert.equal(short(fall(PRIYA)), "visited Grace Clark 75");
  assert.equal(short(reviewRecords(rowsOf(PRIYA, (r) => r[1] === FALL24), [])), "visited Hannah King 65");
  assert.equal(short(reviewRecords(rowsOf(PRIYA, (r) => r[1] === SPRING25), [])), "hosted Ethan Johnson 25");
  // The frozen fields, as 051 writes them.
  assert.deepEqual(fall(PRIYA)[0], {
    log_id: "d3300000-0000-4000-8000-000000000201",
    role: "visited",
    partner_id: GRACE,
    partner_name: "Grace Clark",
    visit_date: "2025-10-16",
    visit_start: "09:35:00",
    visit_end: "10:15:00",
    debrief_date: "2025-10-17",
    debrief_start: "09:40:00",
    debrief_end: "10:15:00",
    minutes: 75,
  });
});

test("reviewRecords: leaves out records in a sent or approved request, never in a returned one", () => {
  const rows = rowsOf(GRACE, (r) => r[1] === FALL25);
  const first = { log_id: "7b519422-031e-5ef3-bb08-d965fd68672a" } as CreditRequest["records"][number];
  const sent = request({ id: "q1", cycle_id: FALL25, status: "sent", records: [first] });
  assert.equal(short(reviewRecords(rows, [sent])), "hosted Priya Shah 35, hosted Wyatt Lewis 45");
  assert.equal(short(reviewRecords(rows, [{ ...sent, status: "approved" }])), "hosted Priya Shah 35, hosted Wyatt Lewis 45");
  assert.equal(reviewRecords(rows, [{ ...sent, status: "returned" }]).length, 3);
});

test("reviewRecords: 0 minutes, no times or an unapproved pairing are never sent; whole minutes per record", () => {
  const [row] = rowsOf(PRIYA, (r) => r[1] === SPRING25);
  assert.equal(reviewRecords([{ ...row, minutes: 0 }], []).length, 0);
  assert.equal(reviewRecords([{ ...row, minutes: null, visit: null, debrief: null }], []).length, 0);
  assert.equal(reviewRecords([{ ...row, creditable: false }], []).length, 0);
  assert.equal(reviewRecords([{ ...row, minutes: 25.5 }], [])[0].minutes, 26);
  assert.equal(reviewRecords([{ ...row, minutes: 0.4 }], []).length, 0);
  assert.equal(wholeMinutes(null), 0);
  assert.equal(wholeMinutes(44.5), 45);
});

test("reviewRecords: visit date, then debrief date (missing last), then id", () => {
  const rows = rowsOf(GRACE, (r) => r[1] === FALL25);
  const [owen, priya, wyatt] = rows;
  const noVisit = { ...wyatt, visit: null, minutes: 45 };
  const sameDay = { ...priya, logId: "0-first", visit: owen.visit, debrief: owen.debrief };
  assert.deepEqual(
    reviewRecords([noVisit, priya, owen, sameDay], []).map((r) => r.log_id),
    ["0-first", owen.logId, priya.logId, noVisit.logId]
  );
});

test("creditDay: the demo shows a later date as DEMO_TODAY; a real school sees its own", () => {
  assert.equal(creditDay("2026-12-14T18:00:00Z", DEMO_SCHOOL_ID), "2025-12-22");
  assert.equal(creditDay("2025-12-21T17:00:00Z", DEMO_SCHOOL_ID), "2025-12-21");
  assert.equal(creditDay("2025-12-22T23:00:00Z", DEMO_SCHOOL_ID), "2025-12-22");
  assert.equal(creditDay("2026-12-14T18:00:00Z", "another-school"), "2026-12-14");
  assert.equal(creditDay(null, DEMO_SCHOOL_ID), null);
  assert.equal(creditDay("nonsense", null), null);
  assert.equal(showCreditDate("2026-12-14T18:00:00Z", DEMO_SCHOOL_ID), "Dec 22, 2025");
  assert.equal(showCreditDate("2026-12-14T18:00:00Z", null), "Dec 14, 2026");
});

const PRIYA_APPROVED = request({
  id: "d3300000-0051-4000-8000-000000000001",
  cycle_id: FALL24,
  status: "approved",
  cycle_name: "Fall 2024",
  minutes: 65,
  sent_at: "2025-01-06T16:00:00Z",
  decided_at: "2025-01-08T15:00:00Z",
  decided_by_name: "Morgan Reyes",
  records: reviewRecords(rowsOf(PRIYA, (r) => r[1] === FALL24), []),
});

test("creditByCycle: the demo teacher after the reset (Fall 2025 and Spring 2025 not sent, Fall 2024 approved)", () => {
  const got = creditByCycle({
    rows: rowsOf(PRIYA),
    cycles,
    requests: [PRIYA_APPROVED],
    today: "2026-12-14",
    schoolId: DEMO_SCHOOL_ID,
  });
  assert.deepEqual(
    got.map((c) => [c.cycleName, c.minutes, c.records, c.chip, c.canSend, c.line]),
    [
      ["Fall 2025", 75, 1, "Not sent", true, "Fall 2025 has ended. Send your hours to your school lead when you’re ready."],
      ["Spring 2025", 25, 1, "Not sent", true, "Spring 2025 has ended. Send your hours to your school lead when you’re ready."],
      ["Fall 2024", 65, 1, "Approved", false, "Approved by Morgan Reyes on Jan 8, 2025."],
    ]
  );
});

test("creditByCycle: running, sent, returned, approved with more, no hours", () => {
  const rows = rowsOf(PRIYA);
  const base = { cycles, today: "2025-12-01", schoolId: "another-school" };
  // Fall 2025 still running on Dec 1, 2025.
  const running = creditByCycle({ ...base, rows, requests: [] })[0];
  assert.deepEqual([running.chip, running.canSend, running.line], [
    "Cycle still running",
    false,
    "Fall 2025 ends Dec 20, 2025. You can send its hours once it has ended.",
  ]);

  const after = { ...base, today: "2026-01-05" };
  const fall25Records = reviewRecords(rowsOf(PRIYA, (r) => r[1] === FALL25), []);
  const sent = request({ id: "s", cycle_id: FALL25, status: "sent", minutes: 75, records: fall25Records, sent_at: "2026-01-02T10:00:00Z" });
  const s = creditByCycle({ ...after, rows, requests: [sent] })[0];
  assert.deepEqual([s.chip, s.tone, s.canSend, s.line], [
    "Sent Jan 2",
    "wait",
    false,
    "Sent to your school lead on Jan 2, 2026. Waiting for a decision.",
  ]);

  const returned = { ...sent, status: "returned" as const, decided_by_name: "Imani Ellis", decided_at: "2026-01-04T10:00:00Z", note: "A second visit, please." };
  const r = creditByCycle({ ...after, rows, requests: [returned] })[0];
  assert.deepEqual([r.chip, r.tone, r.canSend, r.line, r.review.length], ["Returned", "todo", true, "Returned by Imani Ellis on Jan 4, 2026:", 1]);

  // Approved, then a record added after: one more, 40 minutes, not sent yet.
  const approved = { ...returned, status: "approved" as const, note: null };
  const extra = { ...rows[2], logId: "zz-late", partner: "Jack Martin", partnerId: "jack", role: "hosted" as const, minutes: 40 };
  const a = creditByCycle({ ...after, rows: [...rows, extra], requests: [approved] })[0];
  assert.deepEqual([a.chip, a.canSend, a.line], [
    "Approved",
    true,
    "Approved by Imani Ellis on Jan 4, 2026. 1 more record, 40 minutes, not sent yet.",
  ]);

  // Records with no times: nothing to send.
  const none = creditByCycle({ ...after, rows: rows.map((x) => ({ ...x, minutes: null, visit: null, debrief: null })), requests: [] })[0];
  assert.deepEqual([none.chip, none.canSend, none.minutes], ["No hours to send", false, 0]);

  // A sent request in the demo school, sent today (2026), is shown as DEMO_TODAY.
  const demo = creditByCycle({ ...after, schoolId: DEMO_SCHOOL_ID, rows, requests: [{ ...sent, sent_at: "2026-12-14T18:00:00Z" }] })[0];
  assert.equal(demo.chip, "Sent Dec 22");
  assert.equal(demo.line, "Sent to your school lead on Dec 22, 2025. Waiting for a decision.");
});

test("the review step's sentences", () => {
  assert.equal(leadsSentence(["Imani Ellis"]), "Your school lead, Imani Ellis, will see exactly this:");
  assert.equal(
    leadsSentence(["Imani Ellis", "Morgan Reyes"]),
    "Your school leads, Imani Ellis and Morgan Reyes, will see exactly this:"
  );
  assert.equal(leadsSentence([]), "Your school lead will see exactly this:");
  const grace = reviewRecords(rowsOf(GRACE, (r) => r[1] === FALL25), []);
  assert.equal(
    partnersSentence(grace),
    "Your lead will also see that Owen Perez hosted you, Priya Shah visited you and Wyatt Lewis visited you this cycle."
  );
  assert.equal(
    partnersSentence(reviewRecords(rowsOf(PRIYA, (r) => r[1] === FALL25), [])),
    "Your lead will also see that Grace Clark hosted you this cycle."
  );
  assert.equal(partnersSentence([]), null);
  assert.equal(minutesAndHours(75), "75 minutes (1.3 hours)");
  assert.equal(minutesAndHours(60), "60 minutes (1 hour)");
  assert.equal(CREDIT_PROMISE, "Your school lead confirms the hours. Your district or sponsor decides the credit.");
});

test("parseCreditRequest: a row as read, or null", () => {
  const raw = {
    ...PRIYA_APPROVED,
    records: PRIYA_APPROVED.records.map((r) => ({ ...r })),
  };
  assert.deepEqual(parseCreditRequest(raw), PRIYA_APPROVED);
  assert.equal(parseCreditRequest({ ...raw, status: "pending" }), null);
  assert.equal(parseCreditRequest({ ...raw, records: [{ role: "visited" }] }), null);
  assert.equal(parseCreditRequest(null), null);
  assert.deepEqual(parseCreditRequests([raw, { nope: 1 }]).length, 1);
  assert.deepEqual(parseCreditRequests(null), []);
});

test("the lead: waiting oldest first, decided newest first, Needs you, the summary row", () => {
  const grace = request({ id: "g", cycle_id: FALL25, status: "sent", teacher_name: "Grace Clark", minutes: 150,
    records: reviewRecords(rowsOf(GRACE, (r) => r[1] === FALL25), []) });
  const liam = request({ id: "l", cycle_id: FALL25, status: "sent", teacher_name: "Liam Rivera", minutes: 140,
    sent_at: "2025-12-21T17:00:00Z" });
  const priyaNew = request({ id: "p", cycle_id: FALL25, status: "sent", sent_at: "2026-12-14T09:00:00Z" });
  const v = leadCreditView([priyaNew, liam, PRIYA_APPROVED, grace]);
  assert.deepEqual(v.waiting.map((q) => q.id), ["g", "l", "p"]);
  assert.deepEqual(v.decided.map((q) => q.id), [PRIYA_APPROVED.id]);
  const returned = { ...liam, id: "r", status: "returned" as const, decided_at: "2025-12-22T10:00:00Z" };
  assert.deepEqual(leadCreditView([PRIYA_APPROVED, returned]).decided.map((q) => q.id), ["r", PRIYA_APPROVED.id]);
  assert.equal(creditNeeds(2), "2 credit requests");
  assert.equal(creditNeeds(1), "1 credit request");
  assert.equal(creditNeeds(0), null);
  assert.equal(requestSummary(grace), "Fall 2025 · 3 records · 150 min (2.5 h)");
  assert.equal(firstName("Grace Clark"), "Grace");
});

test("creditErrorMessage: the database's words for its refusals; not set up before 051", () => {
  assert.equal(
    creditErrorMessage({ code: "22023", message: "There are no new hours to send for Fall 2024." }),
    "There are no new hours to send for Fall 2024."
  );
  assert.equal(creditErrorMessage({ code: "PGRST202", message: "x" }), "PD credit requests aren’t set up on this site yet.");
  assert.equal(creditErrorMessage({ code: "XX000", message: "boom" }), "Couldn’t save that: boom");
});
