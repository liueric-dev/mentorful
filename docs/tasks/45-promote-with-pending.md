# Task 45: a teacher with a pending request can't be made a lead

Requirement: C12. Lane C, session 3, after task 44. Script `045`.

## Why

Since `040`, a pairing is between two teachers, and the "admin updates pairings" policy checks that. If a teacher
with a pending pairing request is made a school lead (`set_member_role`, `/admin/people`), the lead can no longer
approve or reject that request: it stays pending on `/admin/pairings` with "Your school didn't accept this. Both
people must be teachers in your school."

## Decided (2026-12-14)

- In Wave 6, by the developer. The fix is at the role change: making someone a lead is refused while they are in a
  **pending** pairing of the school, with a message telling the lead to approve or reject it first. Approved
  pairings don't block it (a teacher in last year's pairings can still become a lead; those stay readable).
- `040`'s pairing policies are unchanged.

## What to build

- **`scripts/045_promote_with_pending.sql`**, one transaction: redefine `033`'s `public.set_member_role(p_profile,
  p_role)` with the same gates, codes and messages, plus: when `p_role` is `admin` and the profile is host or
  visitor of a `pending` pairing in the caller's school, raise `22023` "*First Last* has a pending pairing request.
  Approve or reject it first." Lock the profile's pending pairings (or the profile row) so an approval racing the
  role change can't slip between the check and the update. Assert the end state (privileges, `prosecdef`, `anon`
  nothing); safe to re-run; `notify pgrst, 'reload schema'`.
- **`scripts/045_verify.sql`** (rolled back): as a lead, promoting a teacher with a pending request is refused
  (`22023`) and the role is unchanged; after rejecting the request, the promotion goes through; promoting a teacher
  whose pairings are all approved goes through; demoting is unaffected; the existing refusals (your own role,
  another school, not a lead) still hold. `040_verify`'s C12 case sets the role directly, below the function, so it
  still passes; reword its comment to say the function now prevents that state.
- **`/admin/people`:** the refusal reaches the lead through `src/lib/roster.ts`'s mapping (`22023` is already one of
  its codes); the select goes back to the old role, as for other refusals.
- **`scripts/local-db.sh`:** add `045` to `APPLIED` and `VERIFY`.
- **Docs:** C12 Built; CLAUDE.md's script list gets `045` (**WRITTEN, NOT YET APPLIED**; it redefines `033`'s
  `set_member_role`: do not re-run `033` after it).

## Know about

- Before applying on live, the coordinator diffs live's `set_member_role` `prosrc` with `033`'s.
- Rule 9: no new visitor write; role changes are already undone by the reset (`035`).

## Done when

- Lint, `npm test`, `npm run build`, `npm run test:db -- 55433` pass.
- Browser, against live after `045`: as the demo teacher, request a pairing with a colleague; as the demo lead, on
  `/admin/people`, making that colleague a lead is refused with the message; after rejecting the request it works.
  The coordinator calls `reset_demo()` after.
