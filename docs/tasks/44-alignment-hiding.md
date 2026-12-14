# Task 44: alignment and domain counts hide 1-4 (and 0)

Requirements: P17, P1. Lane C, session 3. Script `044`. Task 45 follows in the same session.

## Why

`strategic_alignment()` (script `028`, `/admin`'s "Aligned to priority") hides both counts only when a cycle has
under 5 submitted records. With 5 or more, `aligned` is shown even when it is 1-4, and so is its complement (the
records not tagged with the priority): "2 of 12 records tagged *Belonging*". P1 says a breakdown of private data
under 5 is hidden, zero included. `concern_domain_counts()` (script `009`) leaves a domain with no submitted records
out of its result instead of returning it as null, so a reader can tell 0 from 1-4 (nothing in the app calls it
today).

## Decided (2026-12-14)

- In Wave 6, by the developer, though the demo shows no change: every demo cycle is 5 or more both ways (Fall 2024
  7 of 18, Spring 2025 13 of 26, Fall 2025 10 of 33).
- `aligned` is hidden when it **or** `submitted - aligned` is under 5. `submitted` and `priority` stay as they are.
- While reviewing the plan, by the developer: `strategic_alignment()` also returns `hidden`, as `completion_totals()`
  does since `037`: `{"aligned": "few"}` when `aligned` is under 5, `{"aligned": "most"}` when `submitted - aligned`
  is, both `submitted` and `aligned` `"few"` under 5 submitted records, no `aligned` key with no priority, `{}` when
  nothing is hidden.

## What to build

- **`scripts/044_alignment_hiding.sql`**, one transaction:
  - Redefine `public.strategic_alignment(p_cycle)` with `028`'s gate, `stable`, `SECURITY DEFINER`, `authenticated`
    only and counting rules unchanged; only the hiding changes: `aligned` null when `submitted` is under 5, no
    priority, `aligned` under 5, or `submitted - aligned` under 5, with `hidden` naming why (above).
  - Redefine `public.concern_domain_counts(p_cycle)` with `009`'s signature (`table (domain concern_domain, n int)`),
    gate and grants: one row per value of `concern_domain` in enum order (all five), `n` null under 5, zero included.
  - Assert the end state (both functions' privileges and `prosecdef`, `anon` holds nothing on either); safe to
    re-run; `notify pgrst, 'reload schema'`.
- **`scripts/044_verify.sql`** (rolled back; call `reset_demo()` first, as `028_verify` does): aligned 1-4 hidden,
  untagged 1-4 hidden, 0 aligned hidden, 5+ both ways shown, under 5 submitted all hidden, another school's lead
  `42501`; `concern_domain_counts()` returns five rows with a null for an empty domain. Update `028_verify.sql`
  where it expects a 1-4 count shown; `018_verify`'s "1 row" for `concern_domain_counts()` still holds. Also (found
  planning): `041_verify.sql` and `privacy_verify.sql`'s P1 case expect a domain with no records to be absent; they
  now expect it null.
- **`/admin`** (`src/app/admin/page.tsx`, `src/lib/admin-metrics.ts`): a null `aligned` while `submitted` is shown
  and the cycle has a priority reads its reason from `hidden`: "fewer than 5" (`"few"`) or "all but fewer than 5"
  (`"most"`), as Participation does, and "hidden" for a reason it doesn't know; never "n/a" (which stays for a
  missing function or no priority). Tested in `admin-metrics`' tests.
- **`scripts/local-db.sh`:** add `044` to `APPLIED` and `VERIFY`.
- **Docs:** P17 Built; P1 Built if nothing else in its row is left (say what was checked). CLAUDE.md's script list
  gets `044` (**WRITTEN, NOT YET APPLIED**; it redefines `028`'s and `009`'s functions: do not re-run those after it).

## Know about

- Before applying on live, the coordinator diffs live's `prosrc` of both functions with `028`'s and `009`'s.
- Rule 9: functions only; nothing for the reset.
- `src/app/admin/page.tsx` also gets task 43's card (Lane B): keep your edit to the alignment figure.

## Done when

- Lint, `npm test`, `npm run build`, `npm run test:db -- 55433` pass.
- Browser, against live after `044`: the demo lead's `/admin` shows 10 of 33 (30%) for Fall 2025, 13 of 26 and 7 of
  18 for the earlier cycles, as before.
