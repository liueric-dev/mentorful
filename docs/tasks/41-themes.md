# Task 41: themes on the teacher dashboard

Requirement: T2 (themes: strengths and growth from submitted records). Lane D, session 1. Script `042`.
**Needs Wave 5's `041` on live first** (the demo's history). Applied on live right after a `reset_demo()`.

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
    `domains` null when `submitted` is under 5. `strengths` lists **all 16** preset tags (a tag on no record is 0,
    so null), ordered by count (nulls last), then tag (`collate "C"`); `domains` lists **all five** domains in enum
    order (Celebrations included, null when under 5). The 16 preset tags as a literal list in the function (keep in
    step with `TAG_TO_DOMAIN`, as `013` does).
  - **Demo data:** the demo's sample records have no strength tags, so strengths would be empty. Give every
    submitted demo-school record with null `strength_tags` one or two preset tags of its own domain (none for
    Celebrations), chosen deterministically from its id, in `public.conversation_logs` **and**
    `demo_baseline.conversation_logs`. **The rule must leave the card worth looking at:** Fall 2025's 33 records are
    Classroom 9, Planning 9, Assessment 7, Communication 8, Celebrations 0, so spreading one or two tags evenly over
    each domain's four presets puts most at 2-4, all hidden. Choose a rule (for example, favour two presets per
    domain) so that in Fall 2025 at least 4 presets have 5 or more and at least one preset is on a record but under
    5, and each earlier cycle (Fall 2024: 18 records, Spring 2025: 26) shows at least 2. List the resulting counts
    per cycle in the script's header and assert them, as `041` does.
  - **Preflight** (not `041`'s, which expects the state before `041`): the demo school is at its seed state after
    `041`: 3 cycles, 78 pairings, 77 records, all submitted, no pending pairing, 53 profiles, the two seed admins
    (Morgan Reyes, Imani Ellis), the snapshot holding 3 / 78 / 77, and public equal to the snapshot (`strength_tags`
    included). Either no demo record is tagged (then tag them) or every one this script tags already carries exactly
    its tags in both places (then nothing is written); anything else is refused: call `reset_demo()` first. Must
    pass whether or not task 42's `043` is applied (it doesn't read `activity_times`).
  - Assert the end state; `notify pgrst, 'reload schema'`. Safe to re-run.
- **`scripts/042_verify.sql`** (rolled back): a teacher and a lead of the school get totals, another school's
  teacher gets `42501`, `anon` gets nothing, a count under 5 comes back null, a custom tag is never listed.
- **`/dashboard`:** a "What our school is noticing" card for the current cycle: the strengths with a count (up to
  6, in the function's order), then one line "Other preset strengths: fewer than 5 records each"; the five domains,
  a hidden count reading "fewer than 5". Under 5 records, one line saying so. Its own component; reads
  `school_themes` on the session client (without the function, shows nothing). CSS as its own block.
- **A unit test** that reads `042`'s literal tag list from the script file and holds it equal to
  `TAG_TO_DOMAIN`'s keys (as `deck.ts`'s instrument hash is held by a test).
- **`scripts/local-db.sh`:** add `042` to `APPLIED` and `VERIFY` (after `041`).
- **Docs:** T2 Built (themes); CLAUDE.md's script list gets `042` (**WRITTEN, NOT YET APPLIED**).

## Know about

- `021_verify`, `035_verify` and `041_verify` compare logs with the snapshot; tagging both sides keeps them equal.
  But **`035_verify` pins "no tagged logs"** after its reset (near line 146) and exactly 1 tagged log after its bad
  night (near line 99): change those to "tags as in the snapshot" and "the snapshot's tagged count + 1". Re-running
  `041` after `042` still passes (it compares public with the snapshot). Run every verify script.
- No subtraction rule (P14) for the domains: a record carries its pairing's domain, and `/admin` already shows
  pairings per domain unhidden; counts under 5 are hidden (P1) and that is all.
- Rule 9: no new column, no new visitor write (a visitor's own tags on a new record are already undone by the reset).

## Not in this task

- Themes for the lead, a cycle picker on the card, free-text themes.

## Done when

- Lint, `npm test`, `npm run build`, `npm run test:db -- 55431` pass.
- Browser, against live after `042`: the demo teacher's dashboard shows strengths and domains for Fall 2025 with
  counts, and nothing that isn't a preset tag or a domain.
