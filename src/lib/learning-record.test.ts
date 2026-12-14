// Run with `npm test` (Node's built-in test runner; no packages needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  hoursLabel,
  learningCsv,
  learningCsvFilename,
  learningRows,
  minutesInYear,
  parseLearningTotals,
  schoolYear,
  totalsByYear,
  type LearningCycle,
  type LearningLog,
} from "./learning-record.ts";
import { NO_TIMES, type ActivityTimes } from "./activity-time.ts";

// Priya Shah's three demo records with 043's sample times (task 43's "Know about").
const ME = "priya";
const cycles: LearningCycle[] = [
  { id: "fall24", name: "Fall 2024", academic_year: "2024-25", starts_at: "2024-09-03" },
  { id: "spring25", name: "Spring 2025", academic_year: "2024-25", starts_at: "2025-01-21" },
  { id: "fall25", name: "Fall 2025", academic_year: "2025-26", starts_at: "2025-09-01" },
];
const logs: LearningLog[] = [
  // Seed-style: submitted months after the cycle (the Neon import date), Priya visits Grace.
  { id: "l0201", cycle_id: "fall25", host_id: "grace", visitor_id: ME, status: "submitted", submitted_at: "2026-03-01T08:45:19Z" },
  { id: "l11002", cycle_id: "fall24", host_id: "hannah", visitor_id: ME, status: "submitted", submitted_at: "2024-10-17T20:40:00Z" },
  { id: "l12001", cycle_id: "spring25", host_id: ME, visitor_id: "ethan", status: "submitted", submitted_at: "2025-03-12T21:05:00Z" },
  // Left out: a draft, and a record she is not part of.
  { id: "draft", cycle_id: "fall25", host_id: ME, visitor_id: "jack", status: "draft", submitted_at: null },
  { id: "other", cycle_id: "fall25", host_id: "x", visitor_id: "y", status: "submitted", submitted_at: "2025-10-01T00:00:00Z" },
];
const times = new Map<string, ActivityTimes>([
  ["l0201", { visit_date: "2025-10-16", visit_start: "09:35:00", visit_end: "10:15:00", debrief_date: "2025-10-17", debrief_start: "09:40:00", debrief_end: "10:15:00" }],
  ["l11002", { visit_date: "2024-09-24", visit_start: "11:45:00", visit_end: "12:25:00", debrief_date: "2024-09-27", debrief_start: "10:25:00", debrief_end: "10:50:00" }],
  ["l12001", { visit_date: "2025-02-12", visit_start: "12:10:00", visit_end: "12:50:00", debrief_date: "2025-02-12", debrief_start: "13:30:00", debrief_end: "13:55:00" }],
]);
const names = new Map([
  ["grace", "Grace Clark"],
  ["hannah", "Hannah King"],
  ["ethan", "Ethan Johnson"],
]);

test("schoolYear: the cycle's academic_year, else August to July from its start", () => {
  assert.equal(schoolYear({ academic_year: "2025-26", starts_at: "2025-09-01" }), "2025-26");
  assert.equal(schoolYear({ academic_year: null, starts_at: "2025-09-01" }), "2025-26");
  assert.equal(schoolYear({ academic_year: null, starts_at: "2026-03-01" }), "2025-26");
  assert.equal(schoolYear({ academic_year: "  ", starts_at: "2026-07-31" }), "2025-26");
  assert.equal(schoolYear({ academic_year: null, starts_at: "2026-08-01" }), "2026-27");
  assert.equal(schoolYear({ academic_year: null, starts_at: "1999-09-01" }), "1999-00");
  assert.equal(schoolYear({ academic_year: null, starts_at: null }), null);
  assert.equal(schoolYear(null), null);
});

test("learningRows: Priya's three records, oldest first, minutes by H5", () => {
  const rows = learningRows(ME, logs, times, cycles, names);
  assert.deepEqual(
    rows.map((r) => [r.logId, r.date, r.cycleName, r.schoolYear, r.role, r.partner, r.minutes]),
    [
      ["l11002", "2024-09-24", "Fall 2024", "2024-25", "visited", "Hannah King", 65],
      ["l12001", "2025-02-12", "Spring 2025", "2024-25", "hosted", "Ethan Johnson", 25],
      ["l0201", "2025-10-16", "Fall 2025", "2025-26", "visited", "Grace Clark", 75],
    ]
  );
});

test("learningRows: the school year comes from the cycle, never the record's date", () => {
  // No times: the row's date is the submitted date (2026-03-01, in 2025-26 or 2026-27 by date alone), but
  // the year is the cycle's.
  const rows = learningRows(ME, logs, new Map(), cycles, names);
  const fall25 = rows.find((r) => r.logId === "l0201")!;
  assert.equal(fall25.date, "2026-03-01");
  assert.equal(fall25.schoolYear, "2025-26");
  assert.equal(fall25.minutes, null);
  assert.equal(fall25.visit, null);
});

test("learningRows: the date falls back from the visit to the debrief to the submitted day", () => {
  const debriefOnly = new Map([["l0201", { ...NO_TIMES, debrief_date: "2025-10-20", debrief_start: "15:00", debrief_end: "15:30" }]]);
  const [row] = learningRows(ME, logs.slice(0, 1), debriefOnly, cycles, names);
  assert.equal(row.date, "2025-10-20");
  assert.equal(row.minutes, 30);
  // An all-null row is no times.
  const [none] = learningRows(ME, logs.slice(0, 1), new Map([["l0201", NO_TIMES]]), cycles, names);
  assert.equal(none.minutes, null);
  // An unknown partner or cycle still reads.
  const [unknown] = learningRows(ME, logs.slice(0, 1), times, [], new Map());
  assert.equal(unknown.partner, "A colleague");
  assert.equal(unknown.cycleName, "Unknown cycle");
  assert.equal(unknown.schoolYear, null);
});

test("totalsByYear and minutesInYear: 2024-25 holds two records, 2025-26 one", () => {
  const rows = learningRows(ME, logs, times, cycles, names);
  assert.deepEqual(totalsByYear(rows), [
    { schoolYear: "2025-26", records: 1, minutes: 75, cycles: [{ cycleId: "fall25", cycleName: "Fall 2025", records: 1, minutes: 75 }] },
    {
      schoolYear: "2024-25",
      records: 2,
      minutes: 90,
      cycles: [
        { cycleId: "fall24", cycleName: "Fall 2024", records: 1, minutes: 65 },
        { cycleId: "spring25", cycleName: "Spring 2025", records: 1, minutes: 25 },
      ],
    },
  ]);
  assert.equal(minutesInYear(rows, "2025-26"), 75);
  assert.equal(minutesInYear(rows, "2024-25"), 90);
  assert.equal(minutesInYear(rows, "2026-27"), 0);
  assert.equal(minutesInYear(rows, null), 0);
  assert.equal(hoursLabel(75), "1.3 hours");
  assert.equal(hoursLabel(90), "1.5 hours");
  assert.equal(hoursLabel(60), "1 hour");
  assert.equal(hoursLabel(0), "0 hours");
});

test("learningCsv: sections, CRLF, quoting, the formula guard, no record text", () => {
  const rows = learningRows(ME, logs, times, cycles, new Map([...names, ["hannah", "=King, Hannah"]]));
  const csv = learningCsv({ teacher: "Priya Shah", school: "Mentorful Sandbox" }, rows);
  const lines = csv.split("\r\n");
  assert.equal(csv.includes("\n") && !/[^\r]\n/.test(csv), true, "every line ends with CRLF");
  assert.deepEqual(lines.slice(0, 5), [
    "Professional learning record",
    "Teacher,Priya Shah",
    "School,Mentorful Sandbox",
    "",
    "Date,Cycle,School year,Role,With,Visit date,Visit start,Visit end,Debrief date,Debrief start,Debrief end,Minutes",
  ]);
  assert.equal(lines[5], `2024-09-24,Fall 2024,2024-25,Visited,"'=King, Hannah",2024-09-24,11:45,12:25,2024-09-27,10:25,10:50,65`);
  assert.equal(lines[6], "2025-02-12,Spring 2025,2024-25,Hosted,Ethan Johnson,2025-02-12,12:10,12:50,2025-02-12,13:30,13:55,25");
  assert.equal(lines[7], "2025-10-16,Fall 2025,2025-26,Visited,Grace Clark,2025-10-16,09:35,10:15,2025-10-17,09:40,10:15,75");
  assert.deepEqual(lines.slice(8), [
    "",
    "School year,Cycle,Records,Minutes,Hours",
    "2025-26,Fall 2025,1,75,1.3",
    "2025-26,All cycles,1,75,1.3",
    "2024-25,Fall 2024,1,65,1.1",
    "2024-25,Spring 2025,1,25,0.4",
    "2024-25,All cycles,2,90,1.5",
    "",
  ]);
  assert.equal(csv.startsWith("﻿"), false, "the BOM is added to the downloaded file only");
  assert.equal(learningCsvFilename("2026-12-14"), "professional-learning-record-2026-12-14.csv");
});

test("learningCsv: a record without times leaves its times and minutes empty", () => {
  const rows = learningRows(ME, logs.slice(0, 1), new Map(), cycles, names);
  const lines = learningCsv({ teacher: "P", school: "S" }, rows).split("\r\n");
  assert.equal(lines[5], "2026-03-01,Fall 2025,2025-26,Visited,Grace Clark,,,,,,,");
});

test("parseLearningTotals reads 043's jsonb and nothing else", () => {
  assert.deepEqual(parseLearningTotals({ records: 33, with_times: 33, hours: 64.8, teachers: 51 }), {
    records: 33,
    withTimes: 33,
    hours: 64.8,
    teachers: 51,
  });
  assert.deepEqual(parseLearningTotals({ records: 4, with_times: null, hours: null, teachers: null }), {
    records: 4,
    withTimes: null,
    hours: null,
    teachers: null,
  });
  assert.equal(parseLearningTotals(null), null);
  assert.equal(parseLearningTotals([]), null);
  assert.equal(parseLearningTotals({ with_times: 5 }), null);
  assert.equal(parseLearningTotals({ records: 5, hours: "64.8", with_times: 5, teachers: 5 }), null);
});
