# Task 18: strength tags on a conversation log

Requirement: V3 (optional strength tags: a short preset list plus your own). Lane D, session 5. Script `034`. **Starts
after task 17** (same lane; it adds the tags to the edit form too).

## Why

The spec's log form has optional strength-tag chips; `conversation_logs` has nowhere to store them.

## Decided (Dec 2026)

- **The preset** is the 4 profile strength tags of the log's domain, from `TAG_TO_DOMAIN` in `src/lib/domains.ts` (for
  example Assessment: Rubric Clarity, Feedback Efficiency, Mastery Checks, Data-Informed Reteach), plus free text.
  Celebrations has no preset tags: free text only. The chips follow the domain select.
- **Storage:** a new column `conversation_logs.strength_tags jsonb`, an array of strings, as `profiles.strength_tags`
  is.

## What to build

### Script `034_log_strength_tags.sql`

- `alter table public.conversation_logs add column strength_tags jsonb`, with a CHECK that it is null or a JSON array of
  strings (at most, say, 12 entries of at most 40 characters each; state the numbers in the script).
- `grant update (strength_tags)` to `authenticated`, so the author can change them on a draft (`017`'s policy and
  `030`'s list still apply). Inserts are already granted table-wide; assert it.
- Assert the end state: the column, the CHECK, the full update column list (`017`'s, `030`'s and this one).
- **Does not touch `reset_demo()`.** This adds a column to a table the reset snapshots (README rule 9), so `021_verify`'s
  "covers every column" check fails until task 19 redefines the reset. Say so in the commit message.

`scripts/034_verify.sql`, rolled back: a draft with tags is inserted and edited by its author; the partner can't change
them; a non-array or an over-long tag is refused.

### App

- `LogConversationForm.tsx` and task 17's edit form: chips for the domain's preset tags (toggle on and off), plus a text
  input that adds your own; sent as one field and parsed on the server. Nothing selected stores null.
- `createLog` / `updateDraft`: parse, trim, drop empties and duplicates (case-insensitive), enforce the same limits as
  the CHECK, with a readable message.
- The journal shows a log's tags as chips.
- Pure helpers (the preset for a domain, the parsing) in `src/lib/` with tests.

## Know about

- The admin never sees a log's tags: `conversation_logs` stays pair-private (`011`). Counting tags for leadership would
  go through an aggregate with the cell floor (P1); not in this task.
- The seed's 33 logs have no tags; they stay null.

## Not in this task

- Changing the reset (task 19). Tag statistics anywhere.

## Done when

- `034_verify.sql` passes on a throwaway database; `015`-`025`, `030`, `031`, `032` verify still pass (`021_verify` is
  expected to fail on the new column until task 19; say so).
- Against live after `034` (coordinator), as the demo teacher: pick two preset tags and one of your own, save, see them
  in the journal, edit them on the draft, submit.
- `docs/REQUIREMENTS.md`: V3 Built. The CLAUDE.md script list gets `034`, marked **WRITTEN, NOT YET APPLIED**. The commit
  message says `034` must be applied before merging and that task 19's `035` should follow the same day.
