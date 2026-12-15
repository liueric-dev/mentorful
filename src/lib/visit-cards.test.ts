// Run with `npm test` (Node's built-in test runner; no packages needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addTimesNote,
  cycleLine,
  dateSpan,
  emptyRoleLine,
  pendingLine,
  shortDate,
  shortDateOfTimestamp,
  visitSection,
  visitsHeading,
  type VcCycle,
  type VcLog,
  type VcPairing,
  type VcTimes,
} from "./visit-cards.ts";

// The demo, as on live (task 46's "Know about"): Priya hosts Jack (...0101) and visits Grace (...0102) in Fall 2025;
// Grace wrote the one record (...0201): visit Oct 16, debrief Oct 17, submitted Oct 21.
const ME = "priya";
const FALL: VcCycle = { id: "fall25", name: "Fall 2025", status: "active", starts_at: "2025-09-01", ends_at: "2025-12-20" };
const SPRING: VcCycle = { id: "spring25", name: "Spring 2025", status: "complete", starts_at: "2025-01-21", ends_at: "2025-05-30" };

const pairing = (over: Partial<VcPairing> & { id: string }): VcPairing => ({
  cycle_id: FALL.id,
  host_id: ME,
  visitor_id: "x",
  status: "approved",
  domain: "PLANNING",
  requested_by: null,
  created_at: "2025-09-02T12:00:00Z",
  ...over,
});
const HOSTS_JACK = pairing({ id: "p0101", host_id: ME, visitor_id: "jack", domain: "CLASSROOM", created_at: "2025-09-03T00:00:00Z" });
const VISITS_GRACE = pairing({ id: "p0102", host_id: "grace", visitor_id: ME, domain: "COMMUNICATION" });
const ETHAN_SPRING = pairing({ id: "p-spring", cycle_id: SPRING.id, host_id: ME, visitor_id: "ethan" });

const log = (over: Partial<VcLog> & { id: string; pairing_id: string }): VcLog => ({
  status: "submitted",
  logged_by: "grace",
  submitted_at: "2025-10-21T20:10:00Z",
  created_at: "2025-10-20T12:00:00Z",
  ...over,
});
const GRACE_LOG = log({ id: "l0201", pairing_id: VISITS_GRACE.id });
const GRACE_TIMES: VcTimes = { visit_date: "2025-10-16", debrief_date: "2025-10-17" };

const TODAY = "2026-12-14";

function section(opts: {
  pairings?: VcPairing[];
  logs?: VcLog[];
  times?: [string, VcTimes][];
  cycle?: VcCycle;
  activeCycleId?: string | null;
  today?: string;
}) {
  return visitSection({
    meId: ME,
    cycle: opts.cycle ?? FALL,
    activeCycleId: opts.activeCycleId === undefined ? FALL.id : opts.activeCycleId,
    today: opts.today ?? TODAY,
    pairings: opts.pairings ?? [HOSTS_JACK, VISITS_GRACE, ETHAN_SPRING],
    logs: opts.logs ?? [GRACE_LOG],
    timesByLog: new Map(opts.times ?? [[GRACE_LOG.id, GRACE_TIMES]]),
  });
}

test("the demo teacher: two cards, You visit first, 1 of 2 done, Fall 2025 ended", () => {
  const s = section({});
  assert.equal(s.ended, true);
  assert.deepEqual(s.count, { done: 1, total: 2 });
  assert.deepEqual(s.empty, []);
  assert.deepEqual(
    s.cards.map((c) => [c.role, c.partnerId, c.domain]),
    [
      ["visit", "grace", "COMMUNICATION"],
      ["host", "jack", "CLASSROOM"],
    ]
  );
  assert.equal(visitsHeading(FALL, s), "Fall 2025 ended Dec 20 · 1 of 2 visits done");
  assert.equal(cycleLine(FALL, s.ended), "Fall 2025 ran Sep 1 – Dec 20, 2025");
});

test("the demo teacher's Grace card: Visit Oct 16, Debrief Oct 17, submitted Oct 21 by Grace, read it", () => {
  const [grace] = section({}).cards;
  assert.deepEqual(grace.visit, { done: true, date: "2025-10-16" });
  assert.deepEqual(grace.debrief, {
    kind: "submitted",
    author: "partner",
    date: "2025-10-17",
    submittedAt: "2025-10-21T20:10:00Z",
  });
  assert.equal(grace.timesNote, null);
  assert.deepEqual(grace.actions, [{ kind: "read", logId: "l0201" }]);
  assert.equal(shortDate(grace.visit.date), "Oct 16");
  assert.equal(shortDateOfTimestamp(grace.debrief.kind === "submitted" ? grace.debrief.submittedAt : null), "Oct 21");
});

test("the demo teacher's Jack card: nothing yet, log it", () => {
  const jack = section({}).cards[1];
  assert.equal(jack.done, false);
  assert.deepEqual(jack.visit, { done: false, date: null });
  assert.deepEqual(jack.debrief, { kind: "none" });
  assert.equal(jack.timesNote, null);
  assert.deepEqual(jack.actions, [{ kind: "log" }]);
});

test("a cycle still running: no 'ended' in the heading, 'runs' in the header", () => {
  const s = section({ today: "2025-11-01" });
  assert.equal(s.ended, false);
  assert.equal(visitsHeading(FALL, s), "Fall 2025 · 1 of 2 visits done");
  assert.equal(cycleLine(FALL, s.ended), "Fall 2025 runs Sep 1 – Dec 20, 2025");
  assert.equal(visitsHeading(FALL, section({ today: "2025-12-20" })), "Fall 2025 · 1 of 2 visits done");
});

test("the partner's draft with a visit date ticks the Visit step; the count waits for the submit", () => {
  const draft = log({ id: "d1", pairing_id: HOSTS_JACK.id, logged_by: "jack", status: "draft", submitted_at: null });
  const s = section({
    logs: [GRACE_LOG, draft],
    times: [
      [GRACE_LOG.id, GRACE_TIMES],
      ["d1", { visit_date: "2025-11-04", debrief_date: null }],
    ],
  });
  const jack = s.cards[1];
  assert.deepEqual(jack.visit, { done: true, date: "2025-11-04" });
  assert.deepEqual(jack.debrief, { kind: "draft", author: "partner", date: null });
  assert.equal(jack.done, false);
  assert.deepEqual(s.count, { done: 1, total: 2 });
  assert.equal(jack.timesNote, null, "the draft has times");
  assert.deepEqual(jack.actions, [], "a partner's draft: nothing to log, read or open");
});

test("the reader's own draft with no times: add-times and Open your draft", () => {
  const draft = log({ id: "d2", pairing_id: HOSTS_JACK.id, logged_by: ME, status: "draft", submitted_at: null });
  const jack = section({ logs: [GRACE_LOG, draft] }).cards[1];
  assert.equal(jack.timesNote, "add-times");
  assert.deepEqual(jack.debrief, { kind: "draft", author: "me", date: null });
  assert.deepEqual(jack.visit, { done: false, date: null });
  assert.deepEqual(jack.actions, [{ kind: "draft", logId: "d2" }]);
  assert.equal(
    addTimesNote("Jack"),
    "Add the visit and debrief times before you submit. Without them this visit adds no PD hours, for you or for Jack."
  );
});

test("the partner's draft with no times: partner-adds-times", () => {
  const draft = log({ id: "d3", pairing_id: HOSTS_JACK.id, logged_by: "jack", status: "draft", submitted_at: null });
  const jack = section({ logs: [GRACE_LOG, draft], times: [["d3", { visit_date: null, debrief_date: null }]] }).cards[1];
  assert.equal(jack.timesNote, "partner-adds-times");
});

test("a submitted record without times: no-times, the Visit step done with no date, the debrief without a date", () => {
  const grace = section({ times: [] }).cards[0];
  assert.equal(grace.timesNote, "no-times");
  assert.deepEqual(grace.visit, { done: true, date: null });
  assert.deepEqual(grace.debrief, { kind: "submitted", author: "partner", date: null, submittedAt: "2025-10-21T20:10:00Z" });
});

test("a record the reader submitted reads 'by you'", () => {
  const mine = log({ id: "m1", pairing_id: HOSTS_JACK.id, logged_by: ME, submitted_at: "2025-11-10T10:00:00Z" });
  const s = section({ logs: [GRACE_LOG, mine], times: [["m1", { visit_date: "2025-11-05", debrief_date: "2025-11-06" }]] });
  assert.deepEqual(s.count, { done: 2, total: 2 });
  assert.equal(s.cards[1].debrief.kind === "submitted" && s.cards[1].debrief.author, "me");
});

test("several records on one pairing: the earliest dates win", () => {
  const later = log({ id: "l-later", pairing_id: VISITS_GRACE.id, submitted_at: "2025-11-30T10:00:00Z" });
  const draft = log({ id: "l-draft", pairing_id: VISITS_GRACE.id, logged_by: ME, status: "draft", submitted_at: null });
  const grace = section({
    logs: [later, GRACE_LOG, draft],
    times: [
      ["l-later", { visit_date: "2025-11-20", debrief_date: "2025-11-21" }],
      [GRACE_LOG.id, GRACE_TIMES],
      ["l-draft", { visit_date: "2025-10-02", debrief_date: null }],
    ],
  }).cards[0];
  assert.equal(grace.visit.date, "2025-10-02", "the earliest visit date of any record");
  assert.equal(grace.debrief.kind === "submitted" && grace.debrief.date, "2025-10-17", "the earliest submitted record's");
  assert.deepEqual(grace.actions, [
    { kind: "read", logId: GRACE_LOG.id },
    { kind: "draft", logId: "l-draft" },
  ]);
});

test("earlier cycles' pairings make no cards", () => {
  const s = section({ pairings: [ETHAN_SPRING], logs: [] });
  assert.deepEqual(s.cards, []);
  assert.deepEqual(s.count, { done: 0, total: 0 });
  assert.equal(visitsHeading(FALL, s), "Fall 2025 ended Dec 20 · no visits yet");
  assert.equal(visitsHeading(FALL, section({ pairings: [], logs: [], today: "2025-10-01" })), "Fall 2025 · no visits yet");
});

test("one visit: singular", () => {
  const s = section({ pairings: [VISITS_GRACE] });
  assert.equal(visitsHeading(FALL, s), "Fall 2025 ended Dec 20 · 1 of 1 visit done");
});

test("empty roles: none, with the form while the cycle runs and is the active one", () => {
  const s = section({ pairings: [], logs: [], today: "2025-10-01" });
  assert.deepEqual(s.empty, [
    { role: "visit", request: { kind: "none" }, form: "offered" },
    { role: "host", request: { kind: "none" }, form: "offered" },
  ]);
  assert.equal(emptyRoleLine("visit", "Fall 2025"), "You don't visit anyone in Fall 2025 yet.");
});

test("an empty role's form: ended, no active cycle, another active cycle", () => {
  const roles = (s: ReturnType<typeof section>) => s.empty.map((e) => e.form);
  assert.deepEqual(roles(section({ pairings: [], logs: [] })), ["ended", "ended"]);
  assert.deepEqual(roles(section({ pairings: [], logs: [], today: "2025-10-01", activeCycleId: null })), [
    "no-active-cycle",
    "no-active-cycle",
  ]);
  assert.deepEqual(
    roles(section({ pairings: [], logs: [], activeCycleId: null })),
    ["ended", "ended"],
    "an ended cycle says so even with no active cycle"
  );
  assert.deepEqual(roles(section({ pairings: [], logs: [], today: "2025-10-01", activeCycleId: "other" })), [
    "other-cycle",
    "other-cycle",
  ]);
});

test("a pending request fills its empty role, says who asked, and offers no form", () => {
  const mineAsked = pairing({ id: "r1", host_id: "owen", visitor_id: ME, status: "pending", requested_by: ME });
  const theyAsked = pairing({ id: "r2", host_id: ME, visitor_id: "jack", status: "pending", requested_by: "jack" });
  const s = section({ pairings: [mineAsked, theyAsked], logs: [], today: "2025-10-01" });
  assert.deepEqual(s.cards, []);
  assert.deepEqual(s.empty, [
    { role: "visit", request: { kind: "pending", partnerId: "owen", askedBy: "me" }, form: "pending" },
    { role: "host", request: { kind: "pending", partnerId: "jack", askedBy: "partner" }, form: "pending" },
  ]);
  assert.equal(pendingLine("me", "Owen"), "Waiting for your school lead · you asked");
  assert.equal(pendingLine("partner", "Jack"), "Waiting for your school lead · Jack asked");
});

test("a rejected request shows Not approved and still offers the form", () => {
  const rejected = pairing({ id: "r3", host_id: "hannah", visitor_id: ME, status: "rejected", requested_by: ME });
  const s = section({ pairings: [rejected, HOSTS_JACK], logs: [], today: "2025-10-01" });
  assert.deepEqual(s.empty, [{ role: "visit", request: { kind: "rejected", partnerId: "hannah" }, form: "offered" }]);
  assert.equal(s.cards.length, 1);
});

test("with several requests, the pending one shows, else the newest", () => {
  const oldRejected = pairing({ id: "a", host_id: "a", visitor_id: ME, status: "rejected", created_at: "2025-09-05T00:00:00Z" });
  const newRejected = pairing({ id: "b", host_id: "b", visitor_id: ME, status: "rejected", created_at: "2025-09-09T00:00:00Z" });
  const pending = pairing({ id: "c", host_id: "c", visitor_id: ME, status: "pending", created_at: "2025-09-01T00:00:00Z" });
  const pick = (ps: VcPairing[]) => section({ pairings: ps, logs: [], today: "2025-10-01" }).empty[0].request;
  assert.deepEqual(pick([oldRejected, newRejected, pending]), { kind: "pending", partnerId: "c", askedBy: null });
  assert.deepEqual(pick([newRejected, oldRejected]), { kind: "rejected", partnerId: "b" });
});

test("another cycle's requests don't fill an empty role", () => {
  const old = pairing({ id: "o", cycle_id: SPRING.id, host_id: "z", visitor_id: ME, status: "pending" });
  assert.deepEqual(section({ pairings: [old], logs: [], today: "2025-10-01" }).empty[0].request, { kind: "none" });
});

test("dates: short, spans and timestamps", () => {
  assert.equal(shortDate("2025-09-01"), "Sep 1");
  assert.equal(shortDate("2025-02-30"), null);
  assert.equal(shortDate(null), null);
  assert.equal(dateSpan("2025-09-01", "2025-12-20"), "Sep 1 – Dec 20, 2025");
  assert.equal(dateSpan("2025-09-01", "2025-12-20", false), "Sep 1 – Dec 20");
  assert.equal(dateSpan("2025-09-01", "2026-01-09"), "Sep 1, 2025 – Jan 9, 2026");
  assert.equal(dateSpan("2025-09-01", null), null);
  assert.equal(cycleLine({ ...FALL, ends_at: null }, false), "Fall 2025");
  assert.equal(shortDateOfTimestamp("2025-10-21T23:30:00Z"), "Oct 21", "the UTC date");
  assert.equal(shortDateOfTimestamp("not a date"), null);
});

test("a cycle with no end date has ended only when complete", () => {
  const open: VcCycle = { ...FALL, ends_at: null };
  assert.equal(section({ cycle: open }).ended, false);
  assert.equal(section({ cycle: { ...open, status: "complete" } }).ended, true);
  assert.equal(visitsHeading({ ...open, status: "complete" }, { ended: true, count: { done: 0, total: 1 } }),
    "Fall 2025 has ended · 0 of 1 visit done");
});
