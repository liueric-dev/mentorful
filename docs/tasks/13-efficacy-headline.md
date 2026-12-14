# Task 13: efficacy leads the report

Requirement: S3 (the headline is the efficacy score; the report shows all four dimensions and the network). Lane A,
session 2. No database script. **Starts after task 12.**

## Why

The report opens on the "load-bearing dimension", and efficacy appears only on `/admin` as the "CTE score". The
client's requirement is that the efficacy score leads. Decided Dec 2026: the page header and slide 2 open with it; the
deck stays six slides.

## What to build

- `src/lib/report/findings.ts`: an `efficacyHeadline(stats)` that returns the score and a sentence, for example
  "Collective efficacy: 4.5 of 6 (n 50)." plus one templated clause from data the report already computes (its place
  among the four dimensions). Developmental language only (P10): no "good" or "bad", no rating of people.
- `src/app/report/page.tsx`: the header shows the efficacy headline above the respondent line.
- `src/app/report/slides/BarsSlide.tsx`: the slide's title or lead line is the efficacy headline; the efficacy bar is
  visually marked as the headline. The other three bars and the existing finding stay.
- Tests in `src/lib/report/findings.test.ts` (new, or beside the existing stats tests): the wording on the reference
  numbers, and that the number shown is efficacy's mean, never an average of the four.

## Know about

- The exported PNG/PDF slides come from the same components, so the export picks this up. Check one export.
- The load-bearing, gap and start-here findings stay as they are.

## Not in this task

- Efficacy on the dashboards (D2, T2, Wave 4).

## Done when

- As the demo lead, in a browser: the page header and slide 2 lead with "Collective efficacy 4.5 of 6"; a PNG export of
  slide 2 shows it.
- `docs/REQUIREMENTS.md`: S3 Built.
