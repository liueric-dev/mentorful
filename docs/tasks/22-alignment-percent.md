# Task 22: strategic alignment percent; `/admin` shows the cycle's priority

Requirements: D3 (the percent of records tagged to the priority), D7 (the match tolerates case and spacing). Lane C,
session 4. Script `028`.

## Why

`/admin` shows the school's `strategic_priority`, not the cycle's, and no alignment number. Conversation logs are
pair-private (`011`), so the lead can't count tags from the table; the count has to come from a function, as
`conversation_log_count()` (`014`) does.

## Decided (Dec 2026)

- **Aligned** = a submitted record in the cycle whose `strategic_tag`, lower-cased, trimmed and with runs of whitespace
  collapsed to one space, equals the cycle's `strategic_priority` normalised the same way (D7). Drafts don't count.
- **Under 5 submitted records, no percent** (P1): the function returns nulls and the page says "fewer than 5 records".
- The header shows the **cycle's** priority (V2's decision: the default tag is the cycle's priority, not the school's).

## What to build

### Script `028_strategic_alignment.sql`

- `public.strategic_alignment(p_cycle uuid)` returns jsonb `{submitted, aligned, priority}`, `SECURITY DEFINER`,
  `stable`, EXECUTE to `authenticated` only (revoke from `public` and `anon`, as `018`'s defaults expect). `42501` unless
  `is_school_admin()` and the cycle is in `my_school_id()`. `submitted` and `aligned` are both null when
  `submitted < 5`; `aligned` is also null when the cycle has no priority. Never returns a row or a tag other than the
  cycle's own priority.
- A private immutable helper for the normalisation (no EXECUTE for anyone else), so the rule is written once.
- Asserts its end state; safe to re-run; `notify pgrst, 'reload schema'`.

`scripts/028_verify.sql` (rolled back): as the demo lead on the demo cycle, the numbers match a hand count (the seed's
"AI Adoption" matches 9 of 32 submitted logs; check the real figure first and write it in); a tag differing only in case
or spaces counts; a draft doesn't; a cycle with 4 submitted records gives nulls; a teacher and another school's admin
get `42501`; anon can't execute it.

### App (`src/app/admin/page.tsx`)

- Read `cycles.strategic_priority` with the cycle; the header shows it in place of `schools.strategic_priority`
  (fall back to nothing, not to the school's).
- A metric "Aligned to priority": `aligned / submitted` as a whole percent, note "*a* of *s* records tagged
  *priority*"; nulls show "n/a" with "fewer than 5 records"; no priority shows "no priority set". An RPC error shows
  "n/a" too (the cold-cache case from CLAUDE.md), never a made-up number.
- The percent formatting in a pure helper with a test.

## Know about

- `/admin` is Lane C's file; task 23 also edits it, after this one, in the same session.
- Differencing: the lead can watch the percent move when one record is submitted. The tag is low-sensitivity (the
  pairing the lead already sees carries one), and the under-5 rule is the agreed guard.

## Not in this task

- The cycle filter (C2, Wave 4). Completion (task 23).

## Done when

- `028_verify.sql` passes on a throwaway database; every script in `VERIFY` and `privacy_verify.sql` still pass.
- Against live after `028` (coordinator): the demo lead's `/admin` shows the cycle's priority and the percent that
  `028_verify` counted; the demo teacher still can't open `/admin`.
- `docs/REQUIREMENTS.md`: D3 and D7 Built. CLAUDE.md: `028` in the script list, **WRITTEN, NOT YET APPLIED**. The
  commit message says `028` must be applied before merging.
