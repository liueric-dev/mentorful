# Task specs

One file per task. Run a task with `/task docs/tasks/<file>` in a session of its own. Requirement IDs (A5, P6, ...) are
rows in `docs/REQUIREMENTS.md`, which has the full decisions. A task implements only what its spec says. Anything else it
finds goes into `REQUIREMENTS.md` as a new row, not into the code.

## Wave 1

| Task | Requirement | Lane | Session | Script | Depends on |
|---|---|---|---|---|---|
| [01](01-login-try-as.md) | "Try as" on `/login`, return to the page asked for (O8, M5) | F | 1 | none | none |
| [02](02-session-refresh.md) | Session refresh proxy (O7) | F | 1 | none | none |
| [03](03-lint-clean.md) | Lint passes (O5, part) | F | 1 | none | none |
| [04](04-report-aggregate.md) | Report reads aggregates only, gated to the school lead (P6, P8, P9 code half) | A | 2 | `022` | 01 merged first |
| [05](05-db-scoring.md) | Reverse scoring in the database (S7) | B | 3 | `025` | none |
| [07](07-roster-claim.md) | First sign-in claims your roster row (A5) | E | 3 | `032` | none |
| [06](06-faculty-directory-view.md) | Colleagues read a restricted profile view (T5) | E | 4 | `031` | none |
| [08](08-cycle-screen.md) | Admin creates a cycle (C1) | C | 4 | none | none |
| [09](09-log-strategic-tag.md) | Strategic tag on the log form (V2) | D | 4 | none | none |

Session 1 runs 01, 02, 03 in that order. Session 2 starts 04 once 01 is merged. Sessions 3 and 4 run their tasks in the
order listed.

## How a wave runs

One coordinator session runs a wave; the user does not manage a terminal per lane.

1. **Before the wave:** settle the open decisions its tasks need, then write one spec per task in this folder (numbered
   on from the last task) and add the wave's table here. Commit before starting: worktrees branch from `main`.
2. **Plans together.** The coordinator starts one background agent per session-lane, each in its own worktree. Each
   agent reads its spec(s) and the code and returns a plan without changing anything. The coordinator checks the plans
   against the specs and each other (shared files, script numbers) and shows the user all of them at once for one
   approval.
3. **Build.** The agents build, test, run lint and build, and test any SQL with `scripts/local-db.sh`.
4. **Merge, one branch at a time.** The coordinator reads each diff itself, never only the agent's summary, against its
   spec. If the branch has a script, the user applies it to live (with the database password), then the branch is
   browser-checked against live. Then it merges to `main`, which deploys.
5. **After the wave:** each applied script is added to `APPLIED` in `scripts/local-db.sh` and to CLAUDE.md's setup
   record; worktrees and merged branches are removed; the wave is marked done in its table here.

## Later waves (planned Dec 2026)

The order inside each lane matters; lanes run side by side. Revisit before writing each wave's specs, since a wave can
change what the next one needs.

| Wave | Tasks | Waits on |
|---|---|---|
| 2 | Report: P1 (hide groups under 5), P2 (participation floor), P5 (release after close, with the demo's two surveys), S3 (efficacy leads) · Survey: S6 (per-school link) · Pairing: C3 (request and approve screens) · Log: V3 (strength tags), V4 (edit a draft; needs a script for `017`'s column grant) · Accounts: A4 (invites) · O5 (automated privacy tests) | A4: decide whether invites send email (that would need the service key in a real school's copy, against O3) |
| 3 | P4 (one-time survey codes, replacing `003`/`004`) · C5 (completion, the rule decided in REQUIREMENTS) · D3 (alignment percent; `/admin` shows the cycle's priority) · S5 (CSV export, through the aggregate) | P4: decide how codes are handed out |
| 4 | T1, D1, D4, C2 (completion on both dashboards, the cycle filter) · D2, T2 (Culture Scan score on the dashboards) · S4 (survey templates, baseline vs follow-up) | S4: two closed surveys to compare in the demo |
| 5 | Retake the demo snapshot if earlier waves changed the demo's tables · M1 (three cycles of demo data) · D6 (map loads a 100-teacher school in under 3 seconds) | M1: decide whether the demo needs three cycles |
| When a real school signs on | O8: the second Supabase project and deployment, a setting that turns demo features off, a structure-only seed, and a check that both databases are on the same migrations | a real school |

**Script numbers after Wave 1:** unused reserved numbers stay with their lane (`023`-`024` A, `026`-`027` B, `028`-`029`
C, `030` D). Anything beyond those is assigned from `033` up when a wave's specs are written.

## Rules for every lane

1. **Work in your own worktree and branch.** For example:
   `git worktree add ../mentorful-s1 -b wave1-s1 && cp .env.local ../mentorful-s1/ && cd ../mentorful-s1 && npm ci`.
   Commit on the branch. Do not push to `main`: every push to `main` deploys the live site.
2. **Ports.** Each session uses its own dev server port and its own throwaway Postgres port:

   | Session | Dev server | Throwaway Postgres |
   |---|---|---|
   | 1 | 3001 | none |
   | 2 | 3002 | 55432 |
   | 3 | 3003 | 55433 |
   | 4 | 3004 | 55434 |

   Start the dev server with `npx next dev -p <port>`. Stop it before `npm run build` (the build fails while it runs).
3. **Script numbers are reserved.** A=`022`-`024`, B=`025`-`027`, C=`028`-`029`, D=`030`, E=`031`-`032`. Use only your
   task's number.
4. **Never touch the live database.** Test a script on a throwaway local Postgres:
   `scripts/local-db.sh up <your port>` builds one that matches live (Supabase stand-ins, the seed, every applied script,
   the demo rows) and runs the existing verify scripts. Then apply your script and its `_verify.sql` with
   `psql "$(scripts/local-db.sh url <port>)" -X -f ...`, and re-run the earlier verify scripts. `scripts/local-db.sh down
   <port>` removes it. The coordinator applies scripts to the live project, one at a time, with the database password,
   and adds each to `APPLIED` in `scripts/local-db.sh`.
5. **Browser checks** use Playwright (a dev dependency; its Chromium is installed on this machine).
6. **The database goes in before the code.** If your code needs your script, say so in the commit message. The
   coordinator applies the script to live before merging the branch. The app talks to Supabase's API, which a local
   Postgres can't stand in for, so the browser check of such a task happens after the script is on live: test the
   database side locally, and leave the browser check for that step.
7. **Shared files.** `src/app/admin/page.tsx` belongs to Lane C, `src/app/dashboard/page.tsx` to Lane D. Other tasks
   may make the small edits their spec names there (a query, a notice), nothing structural. Add CSS as its own block
   in `globals.css` with the Edit tool, never `cat >>`.
8. **Docs in the same commit.** Flip your rows' Status in `docs/REQUIREMENTS.md`, editing only those rows. A new script
   gets an entry in CLAUDE.md's script list marked **WRITTEN, NOT YET APPLIED**. The coordinator updates it, and the
   setup record, after applying it.
9. **Demo snapshot.** If a task adds a column to `cycles`, `pairings`, `conversation_logs` or `profiles`, `reset_demo()`
   (script `021`) must be redefined and its snapshot retaken. No Wave 1 task should need this; stop and say so if
   one does.
10. **Finish.** Lint, `npm test` and `npm run build` pass. UI changes are checked in a browser. Commit with
   `Task NN: ...` in the message.
