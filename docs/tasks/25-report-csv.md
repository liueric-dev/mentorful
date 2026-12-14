# Task 25: CSV export of the released report

Requirement: S5 (export results as CSV). Lane A, session 2. No script.

## Why

The report exports PNG and PDF slides; a lead who wants the numbers in a spreadsheet has to copy them by hand.

## Decided (Dec 2026)

- **Built in the browser from the stats the page already has.** No new route, no new database read: the CSV can only
  contain what the released aggregate (`culture_scan_aggregate()`, `022`/`023`) already returned. It is offered only
  when the report is released.

## What to build

- `src/lib/report/csv.ts`: a pure `reportCsv(stats, meta)` returning the file text. Sections, separated by a blank row:
  1. `survey, wave, respondents, dropped, includes_demo_data` (one row; `includes_demo_data` from `includesSynthetic`).
  2. `dimension, items, mean, sd` (four rows, instrument order).
  3. `dimension_a, dimension_b, correlation, partial_correlation` (six rows; partials empty when the covariance is
     null).
  Numbers to 3 decimals; fields quoted per RFC 4180; `\r\n` line ends; no formula-leading characters (`=`, `+`, `-`,
  `@`) at the start of a text field (prefix a `'` if one appears).
- `DeckExport.tsx`: a "CSV" button in `DeckToolbar` downloading `culture-scan-wave-<n>.csv`. The page passes what it
  needs.
- Tests: the reference synthetic numbers (CLAUDE.md "Validated math") appear in the CSV; quoting; a null covariance.

## Not in this task

- Item-level numbers (the aggregate returns dimensions only, by design). Comparing waves (S4).

## Done when

- `npm test` covers `reportCsv`. In the browser (against live, as the demo lead): the CSV opens in a spreadsheet with
  n 50 and means 3.10 / 4.61 / 4.52 / 4.54. `docs/REQUIREMENTS.md`: S5 Built.
