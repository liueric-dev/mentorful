# Task 41: themes on the teacher dashboard

Requirement: T2 (themes: strengths and growth from submitted records). Lane D, session 1. Script `042`.
**Needs Wave 5's `041` on live first** (the demo's history).

## Why

The spec's teacher dashboard shows "aggregated strengths themes" and "aggregated growth themes" from submitted records.
Teachers see their own work and the Culture Scan, but not what the school as a whole is noticing and working on, which is
the "collective" in collective efficacy.

## Decided (2026-12-14)

- **Fixed labels only, never free text.** Records are private to the pair; a school-wide list of free text could carry a
  colleague's name or a pair's detail.
  - **Strengths:** how many of the cycle's submitted records carry each **preset** strength tag (the 16 in
    `TAG_TO_DOMAIN`, `src/lib/domains.ts`). Custom tags are never counted or shown.
  - **Growth:** how many of the cycle's submitted records are in each concern domain (the lead already sees this as
    "What we're working on").
- **Counts under 5 are hidden** (P1; zero counts as under 5). Under 5 submitted records in the cycle, nothing is shown
  but that.
- **The school's current cycle** (`pickCurrentCycle`, task 31), for teachers and leads alike. Shown on `/dashboard` only.

## What to build

- **`scripts/042_school_themes.sql`:**
  - `public.school_themes(p_cycle uuid)`: `SECURITY DEFINER`, `stable`, `authenticated` only, `42501` unless the
    caller has a profile in the cycle's school (`my_school_id()`). Returns jsonb `{submitted, strengths: [{tag,
    count}], domains: [{domain, count}]}` over the cycle's submitted records: `count` null under 5, `strengths` and
    `domains` null when `submitted` is under 5. Strengths ordered by count, then tag. The 16 preset tags as a literal
    list in the function (keep in step with `TAG_TO_DOMAIN`, as `013` does).
  - **Demo data:** the demo's sample records have no strength tags, so strengths would be empty. Give every
    submitted demo-school record with null `strength_tags` one or two preset tags of its own domain (none for
    Celebrations), chosen deterministically from its id, in `public.conversation_logs` **and** `demo_baseline.logs`.
    Preflight as `041`'s (seed state, public equal to the snapshot); after a re-run, nothing left to tag.
  - Assert the end state; `notify pgrst, 'reload schema'`. Safe to re-run.
- **`scripts/042_verify.sql`** (rolled back): a teacher and a lead of the school get totals, another school's
  teacher gets `42501`, `anon` gets nothing, a count under 5 comes back null, a custom tag is never listed.
- **`/dashboard`:** a "What our school is noticing" card: the top strengths (up to 6) with counts, and the five
  domains with counts, for the current cycle; hidden counts read "fewer than 5"; under 5 records, one line saying so.
  Its own component; reads `school_themes` on the session client. CSS as its own block.
- **`scripts/local-db.sh`:** add `042` to `APPLIED` and `VERIFY` (after `041`).
- **Docs:** T2 Built (themes); CLAUDE.md's script list gets `042` (**WRITTEN, NOT YET APPLIED**).

## Know about

- `021_verify`, `035_verify` and `041_verify` compare logs with the snapshot; tagging both sides keeps them equal.
  Run every verify script.
- Rule 9: no new column, no new visitor write (a visitor's own tags on a new record are already undone by the reset).

## Not in this task

- Themes for the lead, a cycle picker on the card, free-text themes.

## Done when

- Lint, `npm test`, `npm run build`, `npm run test:db -- 55431` pass.
- Browser, against live after `042`: the demo teacher's dashboard shows strengths and domains for Fall 2025 with
  counts, and nothing that isn't a preset tag or a domain.
