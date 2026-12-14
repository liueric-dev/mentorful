# Task 36: compare baseline and follow-up on `/report`

Requirement: S4 (part 3: compare baseline and follow-up when there are two). Lane A, session 2. No script. **Starts
after task 32, once task 34 is merged and on live.**

## Why

The instrument is frozen with a hash so that a wave-1 to wave-2 change measures the school, not the questions. Nothing
shows that change yet.

## Decided (2026-12-14)

- **Which two:** the report's survey (`chooseReportSurvey`) and the released survey of the same school with the
  next-lower wave. Both must be released; otherwise there is no comparison and the deck is as now.
- **What it shows:** a new slide, "Since wave *a*", after the dimension means: for each dimension (efficacy first,
  S3), the two means, the difference, and a plain label. The respondents are different and anonymous, so this is not a
  paired comparison: the label is "within noise" when the difference is smaller than twice its standard error,
  `sqrt(sd₁²/n₁ + sd₂²/n₂)`, else "up" or "down". A one-line note says so in plain words. No p-values, no effect sizes.
- **Comparability:** both surveys score the same active questions (the item bank allows one active version, `005`), so
  no check is needed in the app; mention the instrument hash in the slide's footnote as the reason the waves compare.
- The amber demo-data banner applies if either wave has synthetic answers.
- Exports: the slide is part of the deck, so PDF and PNG include it. The CSV (task 25) gains the comparison rows
  (both means, difference, standard error, label) when there is one; keep every existing column and row as it is.

## What to build

- `src/lib/report/`: a pure, tested function from two aggregates to the comparison (with a case on each side of the
  noise line and an exact-tie case), and the choice of the second survey, tested.
- `src/app/report/page.tsx` loads the second aggregate through the existing loader; a new slide in
  `src/app/report/slides/`.
- `src/lib/report/csv.ts`: the extra rows, tested (the existing CSV tests must pass unchanged).

## Know about

- After task 34 on live, the demo compares wave 1 (50 respondents) with wave 2 (46). Work out the expected differences
  and labels from the two aggregates and put them in the test or the commit message.
- `culture_scan_aggregate()` returns `sd` per dimension (`023`); n is the respondents after the listwise drop.

## Not in this task

- More than two waves, trends, per-question changes, comparing other schools.

## Done when

- Lint, `npm test`, `npm run build`, `npm run test:db -- <port>` pass.
- Browser, as the demo lead against live: the deck has the comparison slide with the worked-out numbers and labels;
  the PDF and the CSV include it.
- `docs/REQUIREMENTS.md`: S4 Built (with tasks 34 and 35 merged).
