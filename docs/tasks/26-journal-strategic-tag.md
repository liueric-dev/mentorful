# Task 26: the journal shows a log's strategic tag

Requirement: V15. Lane D, session 2. No script. **Runs after task 25** (same session; different files).

## Why

Once saved, a log's strategic tag is shown nowhere: only the edit form on your own draft has it, and the partner never
sees it.

## What to build

- `src/app/dashboard/ConversationJournal.tsx`: each entry shows its strategic tag as a chip next to the domain chip, to
  both people, drafts and submitted alike; nothing when empty. The query already selects `strategic_tag`.
- Distinguish it from strength tags (task 18's chips), for example a label "Priority:" or a different chip style. Add
  any CSS as its own block in `globals.css` with the Edit tool.

## Done when

- In the browser as the demo teacher: the submitted log by Grace shows its tag; a draft you write shows yours.
  `docs/REQUIREMENTS.md`: V15 Built.
