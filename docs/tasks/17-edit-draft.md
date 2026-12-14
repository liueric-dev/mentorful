# Task 17: edit a draft

Requirements: V4 (a record is an editable draft until submitted; only its author edits it), V10 (a refused save keeps
what was typed), V11 (the server requires a domain), V12 (the domain default follows the partner chosen), V13 (only the
author is offered Submit), V14 (a draft with no tag or domain can be fixed). Lane D, session 5. Script `030`.

## Why

Drafts can be saved and submitted but not edited. `017`'s column grant leaves out `strategic_tag`, so a draft saved
without a tag can never be submitted. Wave 1 found four smaller faults in the same form.

## What to build

### Script `030_draft_tag_editable.sql`

`grant update (strategic_tag) on public.conversation_logs to authenticated;` (grants add up, so `017`'s list stays).
Assert the full column list afterwards: `017`'s eight plus `strategic_tag`, nothing else. `scripts/030_verify.sql`, as
the author, the partner and the admin, rolled back: the author changes a draft's tag; the partner can't (0 rows); a
submitted log's tag can't change; `logged_by`, `host_id` and `pairing_id` are still denied. `017_verify.sql` still
passes.

### App

- **Edit (V4, V14).** On the journal, the author's drafts get "Edit". It opens the draft's fields in the same form as
  "Log a conversation" (domain, strategic tag, the five text fields), prefilled. A new server action `updateDraft` in
  `src/app/dashboard/actions.ts` reads the draft through RLS, refuses unless it is yours and still a draft, validates as
  `createLog` does, and updates only those columns.
- **Only the author submits (V13).** "Submit this entry" shows only on drafts you wrote (`logged_by = me`). The partner
  sees "Draft by *name*, not submitted yet", read-only.
- **Domain required (V11).** `createLog` and `updateDraft` refuse a domain that isn't one of `CONCERN_DOMAINS`, after
  falling back to the pairing's domain, with a readable message. Never store an empty one.
- **Domain follows the partner (V12).** The domain select starts at the chosen pairing's domain and resets when the
  partner changes (as the tag already does, `key={pair.id}`).
- **Keep what was typed (V10).** Submit with `onSubmit`, as `src/app/admin/cycles/CycleForm.tsx` does, so a refusal
  leaves the fields as they were. Same for the edit form.
- `submitBlocker` (`src/lib/strategic-tag.ts`): the message says to edit the draft and add what's missing, instead of
  logging it again.
- Tests: domain validation and fallback, the author-only rule as a pure helper, the new blocker message.

## Know about

- Task 18 (next in this lane) adds strength tags to both forms.
- Task 15 makes a small edit to `src/app/dashboard/page.tsx` (the survey card's prop), and task 16 two more (the pairing
  request form, pending requests). Rebase onto whichever merges first.

## Not in this task

- Deleting a draft. Editing a submitted record (it is read-only by design).

## Done when

- `030_verify.sql` passes on a throwaway database; `015`-`025`, `031`, `032` verify still pass.
- Against live after `030` (coordinator), as the demo teacher: a draft with an emptied tag can be edited, given a tag,
  and submitted; a refused save keeps the text; changing the partner changes the domain default. As the developer's
  teacher login on the partner side of a draft (or a second session), no Submit button shows.
- `docs/REQUIREMENTS.md`: V4, V10, V11, V12, V13 and V14 Built. The CLAUDE.md script list gets `030`, marked **WRITTEN,
  NOT YET APPLIED**. The commit message says `030` must be applied before merging.
