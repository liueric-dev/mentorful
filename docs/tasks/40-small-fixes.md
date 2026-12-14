# Task 40: three small fixes

Requirements: M6 (a failed demo sign-in keeps where the visitor was going), O9 (`@types/d3-force` as a direct dev
dependency), P1 (its status row). Lane F, session 2. No script. **After task 39, same session.**

## M6: a failed demo sign-in keeps `next`

`startDemo` (`src/app/demo/actions.ts`) sends every failure to `/?demo=unavailable` and drops `next`. Send it back to
the page the form was on (the landing page or `/login`), with the notice and the same `next`, validated with
`safeNextPath` and only when one was given, so a second press of "Try as" lands where the visitor was going. Both pages
show the notice and keep `next` on their buttons. Put the path building in a small pure helper and test it (no `next`,
a safe `next`, an unsafe one dropped, each origin page). `startDemoSurvey`'s failures are unchanged.

## O9: `@types/d3-force`

`npm install -D @types/d3-force@^3.0.10` (the version already arriving through reactflow's `@types/d3`), so
`FacultyMapClient`'s types don't depend on another package's dependencies. Commit `package.json` and the lockfile.

## P1: check the status row

P1 says "Not built" while its note describes it as built. Check each breakdown of private data a lead can see:
`concern_domain_counts()` (logs), `culture_scan_aggregate()` (survey), `completion_totals()` (`029`, with `037`'s
complement rule, P14) and `strategic_alignment()` (`028`). If each hides counts under 5, set P1 to Built and list where.
If one doesn't, leave the code alone and add a row saying which.

## Done when

- Lint, `npm test`, `npm run build` pass.
- Browser (local dev server on 3002): with demo sign-in made to fail (for example by starting the dev server without
  `SUPABASE_SERVICE_ROLE_KEY`), pressing "Try as" from `/login?next=/admin/map` comes back to `/login` with the notice
  and the buttons still carry `next=/admin/map`.
- `docs/REQUIREMENTS.md`: M6 and O9 Built; P1 as found.
