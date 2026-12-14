# Task 09: strategic tag on the log form

Requirement: V2 (domain and strategic tag are required before submitting; the tag defaults to the cycle's priority and
can be edited). Lane D, session 4. No database script.

## Why

`createLog` (`src/app/dashboard/actions.ts`) copies the pairing's `strategic_tag` into the log, and the form has no tag
field. A teacher can't see or change it, and nothing requires it.

## What to build

- **A strategic tag field** on `LogConversationForm.tsx`, required, prefilled. The default is the pairing's
  `strategic_tag` if it has one, otherwise the cycle's `strategic_priority`. The spec defaults a pairing's tag to the
  cycle's priority, so either way the chain ends at the cycle's priority (decided Dec 2026: the cycle's priority, never
  the school's).
- **`src/app/dashboard/page.tsx`** (this lane's file) reads each pairing's cycle priority (cycles are readable
  same-school) and passes the default to the form.
- **`createLog`** takes the tag from the form, trimmed, and refuses an empty one with a readable message. Domain is
  already required.
- **`submitLog`** refuses to submit a draft with no domain or no tag (older drafts may lack one), with a readable message.

## Know about

- The tag is set when the draft is created. Editing a draft's fields is V4; `017`'s column grant doesn't include
  `strategic_tag`, so V4 will need a script. Not here.
- The faculty map's strategic-tag colouring reads the pairing's tag, not the log's. Unchanged.
- Showing the cycle's priority (not the school's) on `/admin` belongs to D3. Not here.

## Done when

- As the demo teacher, in a browser: the form shows the tag prefilled; clearing it blocks saving with a message; an
  edited tag is what the new draft stores; submitting works.
- Tests cover the default rule (pairing tag, then cycle priority) and the empty-tag refusal.
- `docs/REQUIREMENTS.md`: V2 Built.
