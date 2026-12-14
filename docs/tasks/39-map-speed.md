# Task 39: the faculty map loads a 100-teacher school in under 3 seconds

Requirement: D6 (the 3-second target, unchecked). Lane F, session 2. No script. **Starts first in its session.**

## Why

The spec says a school of 100 loads the map in under 3 seconds. The demo has 51 teachers, so nothing has checked it.
The database side is three small queries; the risk is the layout, which `FacultyMapClient` runs in the browser (220
force-simulation ticks, then React Flow).

## Decided (2026-12-14)

- **Measured on a test page, no database.** A page renders `FacultyMapClient` from a fixed 100-teacher sample. Nothing
  is written anywhere, and no sample school goes on live.
- **The bar:** the median of 5 loads, with the CPU slowed 4× (a school laptop), from navigation to the map drawn,
  under 3 seconds. Unthrottled numbers are reported too.
- **This task measures; it does not optimise.** If the map misses the bar, record the numbers in D6 and add a row
  saying what is slow. A fix is a later task.

## What to build

- `src/lib/map-fixture.ts`: a deterministic 100-teacher school (about 8 departments, archetypes, strength tags) and
  about 50 approved pairings with domains and strategic tags, in the shape the map page passes to
  `FacultyMapClient`. Tested (counts, no duplicate pairs, every edge's ends are nodes).
- `src/app/dev/map-benchmark/page.tsx`: renders the map from the fixture. `notFound()` unless the server has
  `MAP_BENCHMARK=1`, a local-only setting never set in Vercel, so the page does not exist on the live site.
- `FacultyMapClient.tsx`: one `performance.mark("map-ready")` once the layout has run and the nodes are drawn. No other
  change.
- `scripts/map-benchmark.ts` (`npm run bench:map`): Playwright against a local production build
  (`npm run build`, then `MAP_BENCHMARK=1 npx next start -p 3002`), 5 loads unthrottled and 5 at 4× (CDP
  `Emulation.setCPUThrottlingRate`), printing each time, the median and the worst.
- Also time the live map once as the demo lead (51 teachers, real network and queries), read only, and report it.

## Know about

- Stop the dev server before `npm run build` (README rule 2).
- `MAP_BENCHMARK` is the only new setting; it goes in no `.env` file and not in CLAUDE.md's Env section beyond a line
  saying it is local only.

## Not in this task

- Changing the layout, React Flow settings or queries.

## Done when

- Lint, `npm test`, `npm run build` pass. `npm run bench:map` runs and prints the numbers.
- `docs/REQUIREMENTS.md`: D6 Built if the bar is met, with the numbers (median and worst, both settings, and the live
  51-teacher time); otherwise Partly, with the numbers and a new row.
- The commit message carries the numbers.
